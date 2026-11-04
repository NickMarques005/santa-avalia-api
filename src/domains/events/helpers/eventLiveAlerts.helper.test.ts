import { describe, expect, it } from "vitest";
import { EvaluationStatus } from "@app-types/models/evaluation.model.types";
import { LiveEvaluationGroup, LiveEvaluationSummary, LiveFormAssignmentGroup } from "../dtos/eventLiveEvaluations.dto";
import { LIVE_ABSENT_AFTER_MS, LIVE_UPCOMING_WINDOW_MS, LiveAlertsInput, deriveLiveAlerts } from "./eventLiveAlerts.helper";

const NOW = new Date("2026-10-10T12:00:00.000Z");
const MIN = 60_000;
const at = (offsetMin: number) => new Date(NOW.getTime() + offsetMin * MIN).toISOString();
const atMs = (offsetMin: number) => NOW.getTime() + offsetMin * MIN;

const evaluation = (evaluatorId: string, status: EvaluationStatus): LiveEvaluationSummary => ({
  id: `eval-${evaluatorId}-${status}`,
  contextType: "event",
  eventId: "ev1",
  formId: "form-1",
  projectId: "p1",
  formAssignmentId: "fa1",
  evaluatorId,
  round: 1,
  status,
  scheduledAt: null,
  lockedAt: null,
  lockedById: null,
  createdAt: at(-100),
  updatedAt: at(-10),
});

interface RowSpec {
  evaluatorId: string;
  status?: EvaluationStatus | null; // null = avaliação ainda não criada
  name?: string;
}

const assignmentGroup = (id: string, rows: RowSpec[]): LiveFormAssignmentGroup => ({
  formAssignment: {
    id,
    formId: `form-${id}`,
    projectId: `p-${id}`,
    eventId: "ev1",
    gradedEvaluators: rows.map((row) => ({ userId: row.evaluatorId, name: row.name ?? `Avaliador ${row.evaluatorId}`, role: "evaluator", scheduledAt: null })),
    accessMode: "restricted",
    restrictedToSessionPeriod: true,
    relativeWeight: null,
    createdAt: at(-500),
  },
  formName: `Rubrica ${id}`,
  evaluators: rows.map((row) => ({
    evaluator: { userId: row.evaluatorId, name: row.name ?? `Avaliador ${row.evaluatorId}`, role: "evaluator", scheduledAt: null },
    evaluation: row.status ? evaluation(row.evaluatorId, row.status) : null,
  })),
  aggregateStatus: "scheduled",
});

const group = (
  id: string,
  state: "active" | "future" | "ended",
  startMin: number,
  endMin: number,
  assignments: LiveFormAssignmentGroup[],
  extra: { title?: string; isUnassigned?: boolean } = {},
): LiveEvaluationGroup => ({
  occurrence: {
    id,
    eventId: "ev1",
    slotId: null,
    startsAt: at(startMin),
    endsAt: at(endMin),
    status: "scheduled",
    meta: extra.title ? { title: extra.title } : null,
  },
  temporalState: state,
  projects: [{ projectId: "p1", projectName: "Robô", projectImageUrl: null, disciplines: [], formAssignments: assignments }],
  isUnassigned: extra.isUnassigned ?? false,
});

const input = (overrides: Partial<LiveAlertsInput> = {}): LiveAlertsInput => ({
  now: NOW,
  eventStatus: "in_progress",
  groups: [],
  presence: { onlineIds: new Set(), lastSeenAt: {} },
  lastTransitionError: null,
  ...overrides,
});

const kinds = (alerts: ReturnType<typeof deriveLiveAlerts>) => alerts.map((alert) => alert.kind);

describe("lifecycle_error", () => {
  const error = { kind: "complete" as const, message: "mongo caiu", at: at(-5), attempts: 5 };

  it("vira alerta crítico com os dados da falha e vale mesmo fora de in_progress", () => {
    const [alert] = deriveLiveAlerts(input({ eventStatus: "upcoming", lastTransitionError: error }));
    expect(alert).toMatchObject({
      id: "lifecycle_error:complete",
      kind: "lifecycle_error",
      severity: "critical",
      data: { transition: "complete", message: "mongo caiu", attempts: 5 },
    });
    expect(alert.message).toContain("encerrar");
    expect(alert.message).toContain("5 tentativas");
  });

  it("sem falha, sem alerta", () => {
    expect(deriveLiveAlerts(input())).toEqual([]);
  });
});

describe("só com o evento em andamento", () => {
  it.each(["upcoming", "completed", "cancelled", null])("evento %s não gera alertas de sessão/avaliador", (status) => {
    const groups = [group("s1", "active", -30, 30, [assignmentGroup("fa1", [])]), group("s0", "ended", -120, -60, [assignmentGroup("fa2", [{ evaluatorId: "u1", status: "in_progress" }])])];
    expect(deriveLiveAlerts(input({ eventStatus: status, groups }))).toEqual([]);
  });
});

describe("session_without_evaluator", () => {
  const orphan = [assignmentGroup("fa1", [])];

  it("sessão em andamento com vínculo sem avaliador é crítica", () => {
    const [alert] = deriveLiveAlerts(input({ groups: [group("s1", "active", -10, 50, orphan, { title: "Sessão A" })] }));
    expect(alert).toMatchObject({
      id: "session_without_evaluator:s1",
      kind: "session_without_evaluator",
      severity: "critical",
      data: { sessionId: "s1", sessionTitle: "Sessão A", live: true, total: 1 },
    });
    expect(alert.message).toContain('"Sessão A" está em andamento');
  });

  it("sessão que começa em até 1 h é aviso; mais longe, nada; encerrada, nada", () => {
    const warning = deriveLiveAlerts(input({ groups: [group("s1", "future", 30, 90, orphan)] }));
    expect(warning[0]).toMatchObject({ severity: "warning", data: { live: false } });

    const edge = LIVE_UPCOMING_WINDOW_MS / MIN;
    expect(kinds(deriveLiveAlerts(input({ groups: [group("s1", "future", edge, edge + 60, orphan)] })))).toEqual(["session_without_evaluator"]);
    expect(deriveLiveAlerts(input({ groups: [group("s1", "future", edge + 1, edge + 61, orphan)] }))).toEqual([]);
    expect(deriveLiveAlerts(input({ groups: [group("s1", "ended", -120, -60, orphan)] }))).toEqual([]);
  });

  it("só conta vínculos sem avaliador e limita a lista a 10 (total fica exato)", () => {
    const many = Array.from({ length: 13 }, (_, i) => assignmentGroup(`orf${i}`, []));
    const withEvaluator = assignmentGroup("ok", [{ evaluatorId: "u1", status: "available" }]);
    const [alert] = deriveLiveAlerts(input({ groups: [group("s1", "active", -10, 50, [...many, withEvaluator])] }));

    expect(alert.kind).toBe("session_without_evaluator");
    if (alert.kind === "session_without_evaluator") {
      expect(alert.data.total).toBe(13);
      expect(alert.data.formAssignments).toHaveLength(10);
      expect(alert.data.formAssignments.some((fa) => fa.formAssignmentId === "ok")).toBe(false);
    }
  });

  it("o bucket 'sem sessão' é ignorado; sessão com todos os vínculos atendidos não alerta", () => {
    expect(deriveLiveAlerts(input({ groups: [group("unassigned", "active", -600, 600, orphan, { isUnassigned: true })] }))).toEqual([]);
    const served = [group("s1", "active", -10, 50, [assignmentGroup("fa1", [{ evaluatorId: "u1", status: "available" }])])];
    expect(deriveLiveAlerts(input({ groups: served, presence: { onlineIds: new Set(["u1"]), lastSeenAt: {} } }))).toEqual([]);
  });

  it("vínculo ABERTO sem avaliador não é 'sem avaliador': vira só o aviso de acesso aberto", () => {
    const open = assignmentGroup("fa1", []);
    open.formAssignment.accessMode = "open";
    const [alert, ...rest] = deriveLiveAlerts(input({ groups: [group("s1", "active", -10, 50, [open], { title: "Sessão A" })] }));

    expect(rest).toEqual([]);
    expect(alert).toMatchObject({
      id: "open_assignment_unclaimed:s1",
      kind: "open_assignment_unclaimed",
      severity: "warning",
      data: { sessionId: "s1", total: 1 },
    });
    expect(alert.message).toBe('Existe 1 avaliação com acesso aberto em "Sessão A" e nenhum avaliador começou ainda.');
  });

  it("aberto e restrito na mesma sessão geram um alerta de cada tipo, com contagens separadas", () => {
    const openOnes = [assignmentGroup("o1", []), assignmentGroup("o2", [])];
    openOnes.forEach((fa) => (fa.formAssignment.accessMode = "open"));
    const alerts = deriveLiveAlerts(input({ groups: [group("s1", "active", -10, 50, [...openOnes, assignmentGroup("r1", [])])] }));

    expect(kinds(alerts)).toEqual(["session_without_evaluator", "open_assignment_unclaimed"]);
    expect(alerts[0]).toMatchObject({ data: { total: 1 } });
    expect(alerts[1].message).toBe("Existem 2 avaliações com acesso aberto e nenhum avaliador começou ainda.");
  });

  it("o aviso de acesso aberto só vale com a sessão em andamento", () => {
    const open = assignmentGroup("fa1", []);
    open.formAssignment.accessMode = "open";
    expect(deriveLiveAlerts(input({ groups: [group("s1", "future", 30, 90, [open])] }))).toEqual([]);
    expect(deriveLiveAlerts(input({ groups: [group("s1", "ended", -120, -60, [open])] }))).toEqual([]);
  });
});

describe("evaluator_absent", () => {
  const active = (rows: RowSpec[], startMin = -60) => [group("s1", "active", startMin, 60, [assignmentGroup("fa1", rows)], { title: "Sessão A" })];
  const presence = (online: string[], lastSeenMinAgo: Record<string, number> = {}) => ({
    onlineIds: new Set(online),
    lastSeenAt: Object.fromEntries(Object.entries(lastSeenMinAgo).map(([id, min]) => [id, atMs(-min)])),
  });

  it("offline há mais que o limite, com avaliação aberta em sessão ativa → alerta com os minutos", () => {
    const [alert] = deriveLiveAlerts(
      input({ groups: active([{ evaluatorId: "u1", status: "in_progress", name: "Ana" }]), presence: presence([], { u1: 11 }) }),
    );
    expect(alert).toMatchObject({
      id: "evaluator_absent:s1:u1",
      kind: "evaluator_absent",
      severity: "warning",
      data: { evaluatorId: "u1", evaluatorName: "Ana", sessionId: "s1", openEvaluations: 1, absentMinutes: 11, absentSince: at(-11) },
    });
    expect(alert.message).toContain("Ana está sem conexão há 11 min");
  });

  it("o limite é de 10 min (fronteira inclusiva) e online nunca alerta", () => {
    const rows = [{ evaluatorId: "u1", status: "in_progress" as const }];
    expect(LIVE_ABSENT_AFTER_MS).toBe(10 * MIN);
    expect(deriveLiveAlerts(input({ groups: active(rows), presence: presence([], { u1: 9 }) }))).toEqual([]);
    expect(kinds(deriveLiveAlerts(input({ groups: active(rows), presence: presence([], { u1: 10 }) })))).toEqual(["evaluator_absent"]);
    expect(deriveLiveAlerts(input({ groups: active(rows), presence: presence(["u1"], { u1: 120 }) }))).toEqual([]);
  });

  it("a contagem só começa no início da sessão: nunca visto ou visto antes dela espera 10 min de sessão", () => {
    const rows = [{ evaluatorId: "u1", status: "available" as const }];
    // sessão começou há 5 min, nunca visto → ainda não
    expect(deriveLiveAlerts(input({ groups: active(rows, -5), presence: presence([]) }))).toEqual([]);
    // sessão começou há 15 min, nunca visto → 15 min a contar do início da sessão
    const [never] = deriveLiveAlerts(input({ groups: active(rows, -15), presence: presence([]) }));
    expect(never).toMatchObject({ data: { absentMinutes: 15, absentSince: at(-15) } });
    // visto ontem, sessão começou há 12 min → conta da sessão, não de ontem
    const [yesterday] = deriveLiveAlerts(input({ groups: active(rows, -12), presence: presence([], { u1: 24 * 60 }) }));
    expect(yesterday).toMatchObject({ data: { absentMinutes: 12 } });
  });

  it("só quem tem avaliação ABERTA (available/in_progress) conta; concluída, agendada ou ainda não criada não", () => {
    const quiet = presence([], { u1: 60, u2: 60, u3: 60, u4: 60, u5: 60 });
    const groups = active([
      { evaluatorId: "u1", status: "available" },
      { evaluatorId: "u2", status: "in_progress" },
      { evaluatorId: "u3", status: "completed" },
      { evaluatorId: "u4", status: "scheduled" },
      { evaluatorId: "u5", status: null },
    ]);
    const alerts = deriveLiveAlerts(input({ groups, presence: quiet }));
    expect(alerts.map((a) => (a.kind === "evaluator_absent" ? a.data.evaluatorId : "?")).sort()).toEqual(["u1", "u2"]);
  });

  it("um alerta por avaliador e sessão, somando as avaliações abertas dele", () => {
    const g = group("s1", "active", -60, 60, [
      assignmentGroup("fa1", [{ evaluatorId: "u1", status: "in_progress" }]),
      assignmentGroup("fa2", [{ evaluatorId: "u1", status: "available" }]),
    ]);
    const alerts = deriveLiveAlerts(input({ groups: [g], presence: presence([], { u1: 30 }) }));
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ data: { openEvaluations: 2 } });
  });

  it("só em sessão ativa (nada em sessão futura ou encerrada)", () => {
    const rows = [{ evaluatorId: "u1", status: "available" as const }];
    const gs = [group("f", "future", 5, 60, [assignmentGroup("fa1", rows)]), group("e", "ended", -120, -60, [assignmentGroup("fa2", rows)])];
    expect(kinds(deriveLiveAlerts(input({ groups: gs, presence: presence([], { u1: 60 }) })))).toEqual(["evaluations_overdue"]);
  });

  it("presença indisponível (Redis fora) suprime a ausência em vez de acusar todo mundo", () => {
    const groups = active([{ evaluatorId: "u1", status: "in_progress" }]);
    expect(deriveLiveAlerts(input({ groups, presence: null }))).toEqual([]);
  });
});

describe("evaluations_overdue", () => {
  it("sessão encerrada com avaliação não enviada → alerta com contagens", () => {
    const g = group("s0", "ended", -180, -60, [
      assignmentGroup("fa1", [
        { evaluatorId: "u1", status: "in_progress" },
        { evaluatorId: "u2", status: "scheduled" },
        { evaluatorId: "u3", status: "completed" },
      ]),
      assignmentGroup("fa2", [{ evaluatorId: "u1", status: "available" }]),
    ]);
    const [alert] = deriveLiveAlerts(input({ groups: [g] }));
    expect(alert).toMatchObject({
      id: "evaluations_overdue:s0",
      kind: "evaluations_overdue",
      severity: "warning",
      data: { sessionId: "s0", endedAt: at(-60), openEvaluations: 3, evaluators: 2 },
    });
  });

  it("tudo concluído, no_show ou not_evaluated não é atraso", () => {
    const g = group("s0", "ended", -180, -60, [
      assignmentGroup("fa1", [
        { evaluatorId: "u1", status: "completed" },
        { evaluatorId: "u2", status: "no_show" },
        { evaluatorId: "u3", status: "not_evaluated" },
        { evaluatorId: "u4", status: null },
      ]),
    ]);
    expect(deriveLiveAlerts(input({ groups: [g] }))).toEqual([]);
  });
});

describe("ordem dos alertas", () => {
  it("críticos primeiro; depois por tipo; empate pela ordem das sessões", () => {
    const groups = [
      group("ended", "ended", -180, -60, [assignmentGroup("fa1", [{ evaluatorId: "u9", status: "in_progress" }])]),
      group("live", "active", -60, 60, [assignmentGroup("fa2", [{ evaluatorId: "u1", status: "in_progress" }]), assignmentGroup("fa3", [])]),
      group("soon", "future", 20, 80, [assignmentGroup("fa4", [])]),
    ];
    const alerts = deriveLiveAlerts(
      input({
        groups,
        presence: { onlineIds: new Set(), lastSeenAt: { u1: atMs(-30) } },
        lastTransitionError: { kind: "start", message: "x", at: at(-1), attempts: 2 },
      }),
    );

    expect(alerts.map((a) => `${a.severity}:${a.id}`)).toEqual([
      "critical:lifecycle_error:start",
      "critical:session_without_evaluator:live",
      "warning:session_without_evaluator:soon",
      "warning:evaluator_absent:live:u1",
      "warning:evaluations_overdue:ended",
    ]);
  });

  it("a mesma entrada produz os mesmos ids (estáveis)", () => {
    const groups = [group("live", "active", -60, 60, [assignmentGroup("fa3", [])])];
    const a = deriveLiveAlerts(input({ groups })).map((x) => x.id);
    const b = deriveLiveAlerts(input({ groups })).map((x) => x.id);
    expect(a).toEqual(b);
  });
});
