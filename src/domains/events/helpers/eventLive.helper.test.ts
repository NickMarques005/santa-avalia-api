import { describe, expect, it } from "vitest";
import { AcademicEvent, EventMember } from "@app-types/features/event/event.types";
import { EventSession } from "@app-types/features/eventSession/eventSession.types";
import { EventPeriod } from "@app-types/features/period/period.types";
import {
  EvaluationStatusByProjectRow,
  LIVE_MEMBERS_PREVIEW_LIMIT,
  buildLivePermissions,
  canViewAllLiveEvaluations,
  computeLiveDashboard,
  computeLiveUserStats,
  countOverdueEvaluations,
  findAwaitingAssignments,
  findAcceptingOpenAssignments,
  isAllEvaluationWorkDone,
  pickLiveSettings,
  previewLiveMembers,
  toLiveOccurrence,
  toLiveOccurrences,
} from "./eventLive.helper";

const member = (id: string, overrides: Partial<EventMember> = {}): EventMember =>
  ({ id, uid: `uid-${id}`, name: `Membro ${id}`, avatar: null, role: "evaluator", ...overrides }) as EventMember;

const eventWith = (members: EventMember[], roles: Record<string, Record<string, boolean>> = {}): AcademicEvent =>
  ({ id: "ev1", members, settings: { roles } }) as unknown as AcademicEvent;

describe("buildLivePermissions", () => {
  it("organizador tem tudo, inclusive gerenciar o ciclo de vida", () => {
    const event = eventWith([member("1", { isOrganizer: true, role: "professor" })]);
    expect(buildLivePermissions(event, "uid-1")).toEqual({
      isOrganizer: true,
      isUserMember: true,
      canManageSettings: true,
      canManageResources: true,
      canGrade: true,
      canExportData: true,
      canGenerateReports: true,
      canManageLifecycle: true,
      canViewAlerts: true,
      canViewResults: true,
      canManageEvaluations: true,
      canEditEvent: true,
      canManageSessions: true,
    });
  });

  it("membro comum só tem o que o papel dele permite — e canManageLifecycle é canPublish", () => {
    const event = eventWith([member("2", { role: "evaluator" })], {
      evaluator: { canGrade: true, canPublish: false, canManageResources: false },
    });
    expect(buildLivePermissions(event, "uid-2")).toMatchObject({
      isOrganizer: false,
      isUserMember: true,
      canGrade: true,
      canManageResources: false,
      canManageLifecycle: false,
    });

    const publisher = eventWith([member("3", { role: "professor" })], { professor: { canPublish: true } });
    expect(buildLivePermissions(publisher, "uid-3").canManageLifecycle).toBe(true);
  });

  it("canViewResults é canManageEvaluations (a mesma regra de GET /events/:id/results)", () => {
    const manager = eventWith([member("4", { role: "professor" })], { professor: { canManageEvaluations: true } });
    expect(buildLivePermissions(manager, "uid-4").canViewResults).toBe(true);
    const evaluator = eventWith([member("5", { role: "evaluator" })], { evaluator: { canGrade: true } });
    expect(buildLivePermissions(evaluator, "uid-5").canViewResults).toBe(false);
  });

  it("canManageEvaluations vem só dele — canManageResources sozinho não gerencia avaliações de terceiros", () => {
    const manager = eventWith([member("6", { role: "professor" })], { professor: { canManageEvaluations: true } });
    expect(buildLivePermissions(manager, "uid-6").canManageEvaluations).toBe(true);
    const resources = eventWith([member("7", { role: "professor" })], { professor: { canManageResources: true } });
    const permissions = buildLivePermissions(resources, "uid-7");
    expect(permissions.canManageResources).toBe(true);
    expect(permissions.canManageEvaluations).toBe(false);
  });

  it("quem não é membro não tem nada", () => {
    const event = eventWith([member("1", { isOrganizer: true })]);
    const permissions = buildLivePermissions(event, "uid-estranho");
    expect(permissions.isUserMember).toBe(false);
    expect(Object.values(permissions).every((value) => value === false)).toBe(true);
  });
});

describe("canViewAllLiveEvaluations / canViewAlerts", () => {
  const roles = {
    evaluator: { canGrade: true },
    monitor: { canManageEvaluations: true },
    coordinator: { canManageResources: true },
  };
  const event = eventWith(
    [
      member("1", { isOrganizer: true, role: "professor" }),
      member("2", { role: "evaluator" }),
      member("3", { role: "monitor" }),
      member("4", { role: "coordinator" }),
    ],
    roles,
  );

  it("organizador, quem gerencia avaliações e quem gerencia recursos veem todos os avaliadores", () => {
    for (const uid of ["uid-1", "uid-3", "uid-4"]) {
      expect(canViewAllLiveEvaluations(event, uid)).toBe(true);
      expect(buildLivePermissions(event, uid).canViewAlerts).toBe(true);
    }
  });

  it("avaliador comum e quem nem é membro não veem", () => {
    for (const uid of ["uid-2", "uid-estranho"]) {
      expect(canViewAllLiveEvaluations(event, uid)).toBe(false);
      expect(buildLivePermissions(event, uid).canViewAlerts).toBe(false);
    }
  });
});

describe("countOverdueEvaluations", () => {
  const NOW = new Date("2026-10-10T12:00:00.000Z");
  const at = (min: number) => new Date(NOW.getTime() + min * 60_000);
  const windows = new Map([
    ["ended", { restricted: true, window: { startsAt: at(-120), endsAt: at(-30) } }],
    ["ongoing", { restricted: true, window: { startsAt: at(-10), endsAt: at(50) } }],
    ["future", { restricted: true, window: { startsAt: at(30), endsAt: at(90) } }],
    ["free", { restricted: false, window: { startsAt: at(-120), endsAt: at(-30) } }],
  ]);

  it("só conta não iniciadas de vínculo restrito cuja sessão já terminou", () => {
    const rows = [
      { formAssignmentId: "ended", status: "available" as const, count: 2 },
      { formAssignmentId: "ended", status: "scheduled" as const, count: 1 },
      { formAssignmentId: "ongoing", status: "available" as const, count: 4 },
      { formAssignmentId: "future", status: "scheduled" as const, count: 5 },
      { formAssignmentId: "free", status: "available" as const, count: 7 },
      { formAssignmentId: "sem-contexto", status: "available" as const, count: 9 },
    ];
    expect(countOverdueEvaluations(rows, windows, NOW)).toBe(3);
  });
});

describe("computeLiveDashboard", () => {
  const rows: EvaluationStatusByProjectRow[] = [
    { projectId: "p1", status: "completed", count: 3 },
    { projectId: "p2", status: "completed", count: 2 },
    { projectId: "p2", status: "in_progress", count: 1 },
    { projectId: "p3", status: "scheduled", count: 2 },
    { projectId: "p3", status: "available", count: 1 },
    { projectId: "p4", status: "in_progress", count: 1 },
    { projectId: "p5", status: "no_show", count: 1 },
    { projectId: "p5", status: "not_evaluated", count: 2 },
  ];

  it("agrupa os status como o painel do front (pendente = scheduled+available, andamento = in_progress)", () => {
    expect(computeLiveDashboard(rows, 4)).toEqual({
      totalScheduledEvaluations: 13,
      openAwaitingCount: 0,
      unassignedAssignmentCount: 0,
      openAcceptingCount: 0,
      openClosableCount: 0,
      pendingProjectCount: 3, // p2, p3, p4
      completedCount: 5,
      pendingCount: 3,
      overdueCount: 0,
      inProgressCount: 2,
      notEvaluatedCount: 2,
      noShowCount: 1,
      evaluatedProjectCount: 1, // p1 (p5 só tem ausência/não avaliado: sem nota)
      evaluatorCount: 4,
    });
  });

  it("ausência não tira o projeto que tem nota; projeto só com ausência não conta", () => {
    const only = computeLiveDashboard(
      [
        { projectId: "a", status: "completed", count: 1 },
        { projectId: "b", status: "completed", count: 4 },
        { projectId: "b", status: "no_show", count: 1 },
        { projectId: "c", status: "no_show", count: 2 },
      ],
      2,
    );
    expect(only.evaluatedProjectCount).toBe(2);
  });

  it("sem avaliações devolve zeros (não NaN nem undefined)", () => {
    expect(computeLiveDashboard([], 0)).toEqual({
      totalScheduledEvaluations: 0,
      openAwaitingCount: 0,
      unassignedAssignmentCount: 0,
      openAcceptingCount: 0,
      openClosableCount: 0,
      pendingProjectCount: 0,
      completedCount: 0,
      pendingCount: 0,
      overdueCount: 0,
      inProgressCount: 0,
      notEvaluatedCount: 0,
      noShowCount: 0,
      evaluatedProjectCount: 0,
      evaluatorCount: 0,
    });
  });

  it("atrasadas saem de pendentes e viram overdueCount (subconjunto das não iniciadas)", () => {
    const dashboard = computeLiveDashboard(rows, 4, 2);
    expect(dashboard.pendingCount).toBe(1);
    expect(dashboard.overdueCount).toBe(2);
    expect(computeLiveDashboard(rows, 4, 99).pendingCount).toBe(0); // nunca negativo
  });

  it("linha com contagem 0 não conta como projeto", () => {
    expect(computeLiveDashboard([{ projectId: "z", status: "completed", count: 0 }], 0).evaluatedProjectCount).toBe(0);
  });
});

describe("computeLiveUserStats", () => {
  it("soma as concluídas e conta projetos distintos", () => {
    expect(
      computeLiveUserStats([
        { projectId: "p1", count: 2 },
        { projectId: "p2", count: 1 },
      ]),
    ).toEqual({ evaluationsCompletedByUser: 3, projectsEvaluatedByUser: 2 });
    expect(computeLiveUserStats([])).toEqual({ evaluationsCompletedByUser: 0, projectsEvaluatedByUser: 0 });
  });
});

describe("previewLiveMembers", () => {
  it("organizadores primeiro, só id/nome/avatar, com limite", () => {
    const members = [
      member("1"),
      member("2", { isOrganizer: true, avatar: "https://img/2.png" }),
      member("3"),
      ...Array.from({ length: 10 }, (_, i) => member(`x${i}`)),
    ];
    const preview = previewLiveMembers(members);

    expect(preview).toHaveLength(LIVE_MEMBERS_PREVIEW_LIMIT);
    expect(preview[0]).toEqual({ id: "2", name: "Membro 2", avatar: "https://img/2.png" });
    expect(Object.keys(preview[1]).sort()).toEqual(["avatar", "id", "name"]);
    expect(preview[1].avatar).toBeNull();
    expect(previewLiveMembers(undefined)).toEqual([]);
  });
});

describe("sessões → ocorrências do live", () => {
  const period = {
    timezone: "America/Sao_Paulo",
    slots: [{ id: "slot-1", meta: { title: "Sessão do slot", location: "Sala 1", isVirtual: false } }],
  } as unknown as EventPeriod;

  const session = (overrides: Partial<EventSession> = {}): EventSession => ({
    id: "s1",
    eventId: "ev1",
    slotId: "slot-1",
    date: "2026-10-10",
    startsAt: "2026-10-10T13:00:00.000Z",
    endsAt: "2026-10-10T15:00:00.000Z",
    orphaned: false,
    status: "upcoming",
    createdAt: "2026-10-01T00:00:00.000Z",
    ...overrides,
  });

  it("herda o meta do slot e cai no fuso do período", () => {
    expect(toLiveOccurrence(session(), period)).toEqual({
      id: "s1",
      eventId: "ev1",
      slotId: "slot-1",
      startsAt: "2026-10-10T13:00:00.000Z",
      endsAt: "2026-10-10T15:00:00.000Z",
      timezone: "America/Sao_Paulo",
      status: "scheduled",
      meta: { title: "Sessão do slot", location: "Sala 1", isVirtual: false },
    });
  });

  it("o override da sessão vale sobre o slot (inclusive isVirtual=false explícito)", () => {
    const occurrence = toLiveOccurrence(session({ title: "Título próprio", isVirtual: true, timezone: "UTC" }), period);
    expect(occurrence.meta).toEqual({ title: "Título próprio", location: "Sala 1", isVirtual: true });
    expect(occurrence.timezone).toBe("UTC");

    expect(toLiveOccurrence(session({ isVirtual: false }), {
      slots: [{ id: "slot-1", meta: { isVirtual: true } }],
    } as unknown as EventPeriod).meta?.isVirtual).toBe(false);
  });

  it("sem override nem meta no slot, meta é null; sem fuso algum, a chave some", () => {
    const occurrence = toLiveOccurrence(session({ slotId: "slot-que-sumiu" }), { slots: [] } as unknown as EventPeriod);
    expect(occurrence.meta).toBeNull();
    expect(occurrence).not.toHaveProperty("timezone");
    expect(toLiveOccurrence(session(), null).meta).toBeNull();
  });

  it("descarta órfãs e ordena por início", () => {
    const occurrences = toLiveOccurrences(
      [
        session({ id: "tarde", startsAt: "2026-10-10T18:00:00.000Z", endsAt: "2026-10-10T19:00:00.000Z" }),
        session({ id: "orfa", orphaned: true }),
        session({ id: "cedo", startsAt: "2026-10-10T08:00:00.000Z", endsAt: "2026-10-10T09:00:00.000Z" }),
      ],
      period,
    );
    expect(occurrences.map((o) => o.id)).toEqual(["cedo", "tarde"]);
  });
});

describe("pickLiveSettings", () => {
  it("leva só os grupos relevantes ao live e omite os ausentes", () => {
    const picked = pickLiveSettings({
      visibility: "private",
      registration: { enabled: true },
      evaluation: { anonymous: true },
      reports: { allowEvaluatorSelfReports: true },
    } as never);

    expect(picked).toEqual({ evaluation: { anonymous: true }, reports: { allowEvaluatorSelfReports: true } });
    expect(pickLiveSettings(undefined)).toEqual({});
  });
it("vínculo aguardando (aberto sem ninguém / designado sem avaliador) é 1 avaliação prevista e deixa o projeto pendente", () => {
    const dashboard = computeLiveDashboard(
      [{ projectId: "a", status: "completed", count: 1 }],
      1,
      0,
      [
        { projectId: "a", kind: "open" },
        { projectId: "b", kind: "open" },
        { projectId: "c", kind: "unassigned" },
      ],
    );
    expect(dashboard).toMatchObject({
      totalScheduledEvaluations: 4,
      completedCount: 1,
      openAwaitingCount: 2,
      unassignedAssignmentCount: 1,
      pendingProjectCount: 3,
      evaluatedProjectCount: 0,
    });
  });
});


describe("findAcceptingOpenAssignments", () => {
  const active = new Set(["p1", "p2"]);
  const open = (id: string, extra: Record<string, unknown> = {}) => ({
    _id: id,
    projectId: "p1",
    accessMode: "open",
    gradedEvaluators: [{}],
    openEvaluatorsLimit: 3,
    openClosedAt: null,
    ...extra,
  });
  it("aberto com avaliação, vagas não encerradas e sem lotar aceita gente nova; closable = já tem concluída", () => {
    const rows = findAcceptingOpenAssignments(
      [
        open("a"), // aceitando, com concluída
        open("b"), // aceitando, só em andamento
        open("c", { openClosedAt: new Date() }), // vagas encerradas
        open("d", { gradedEvaluators: [{}, {}, {}] }), // lotado
        open("e"), // sem avaliação: é "aguardando", não entra
        open("f", { accessMode: "restricted" }),
        open("g", { projectId: "p9" }), // projeto inativo
      ],
      active,
      new Set(["a", "b", "c", "d", "f", "g"]),
      new Set(["a", "c", "d"]),
    );
    expect(rows).toEqual([
      { projectId: "p1", closable: true },
      { projectId: "p1", closable: false },
    ]);
  });
});

describe("isAllEvaluationWorkDone", () => {
  const done = computeLiveDashboard([{ projectId: "a", status: "completed", count: 2 }], 1);
  it("só com tudo resolvido, nada aguardando, nenhum aberto aceitando e ao menos uma concluída", () => {
    expect(isAllEvaluationWorkDone(done)).toBe(true);
    expect(isAllEvaluationWorkDone({ ...done, openAcceptingCount: 1 })).toBe(false);
    expect(isAllEvaluationWorkDone({ ...done, openAwaitingCount: 1 })).toBe(false);
    expect(isAllEvaluationWorkDone({ ...done, unassignedAssignmentCount: 1 })).toBe(false);
    expect(isAllEvaluationWorkDone({ ...done, inProgressCount: 1 })).toBe(false);
    expect(isAllEvaluationWorkDone({ ...done, overdueCount: 1 })).toBe(false);
    expect(isAllEvaluationWorkDone({ ...done, completedCount: 0 })).toBe(false);
  });
});

describe("findAwaitingAssignments", () => {
  const active = new Set(["p1", "p2", "p3"]);
  it("aberto sem avaliação e designado sem avaliador aguardam; com avaliação ou projeto inativo, não", () => {
    const rows = findAwaitingAssignments(
      [
        { _id: "fa1", projectId: "p1", accessMode: "open", gradedEvaluators: [] },
        { _id: "fa2", projectId: "p2", accessMode: "restricted", gradedEvaluators: [] },
        { _id: "fa3", projectId: "p3", accessMode: "restricted", gradedEvaluators: [{}] },
        { _id: "fa4", projectId: "p3", accessMode: "open", gradedEvaluators: [{}] },
        { _id: "fa5", projectId: "gone", accessMode: "open", gradedEvaluators: [] },
      ],
      active,
      new Set(["fa4"]),
    );
    expect(rows).toEqual([
      { projectId: "p1", kind: "open" },
      { projectId: "p2", kind: "unassigned" },
    ]);
  });
});
