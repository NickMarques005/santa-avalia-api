import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `computeEventReadiness` com Mongo SUBSTITUÍDO: prova que o horário marcado dos avaliadores fora da janela do
 * vínculo (sessão designada ou período do evento) vira blocker de publicação — e que o caso válido não bloqueia.
 */

const state = vi.hoisted(() => ({
  assignments: [] as Record<string, unknown>[],
  sessionAssignments: [] as { formAssignmentId: string; eventSessionId: string }[],
  sessions: [] as Record<string, unknown>[],
  orphaned: [] as Record<string, unknown>[],
  conflicts: new Set<string>(),
  forms: [{ _id: "f1", status: "published", title: "Rubrica", settings: { evaluation: { scoringMode: "enabled" } } }] as Record<string, unknown>[],
}));

vi.mock("../repositories/eventCore.repository", () => ({ findEventById: vi.fn() }));
// Conflito de interesse (4a-5): as consultas ao Mongo são testadas à parte; aqui só o blocker que o service monta.
vi.mock("@domains/evaluations/services/evaluatorConflict.service", () => ({ loadConflictedPairs: vi.fn(async () => state.conflicts) }));
vi.mock("../../projects/repositories/project.repository", () => ({
  findProjectsByEventId: vi.fn(async () => [{ _id: "p1", name: "Projeto Solar", isPublished: true }]),
}));
vi.mock("../../forms/repositories/form.repository", () => ({
  FormRepository: { findStatusesByIds: vi.fn(async () => state.forms) },
}));
vi.mock("../../formAssignments/repositories/formAssignment.repository", () => ({
  FormAssignmentRepository: { findRawByEvent: vi.fn(async () => state.assignments) },
}));
vi.mock("../../eventSessions/repositories/projectSessionAssignment.repository", () => ({
  ProjectSessionAssignmentRepository: {
    findByFormAssignmentIds: vi.fn(async () => state.sessionAssignments),
    distinctAssignedSessionIdsByEvent: vi.fn(async () => state.sessionAssignments.map((s) => s.eventSessionId)),
  },
}));
vi.mock("../../eventSessions/repositories/eventSession.repository", () => ({
  EventSessionRepository: {
    findOrphanedByEventId: vi.fn(async () => state.orphaned),
    countByEventId: vi.fn(async () => state.sessions.length),
    findByIds: vi.fn(async () => state.sessions),
  },
}));

import { computeEventReadiness } from "./eventPublishReadiness.service";

// Fuso padrão do evento: America/Sao_Paulo (UTC-3).
const brt = (iso: string) => new Date(`${iso}-03:00`);

const event = () => ({
  _id: "ev1",
  period: { startDate: "2099-10-12", endDate: "2099-10-14" },
  effectiveStartAt: brt("2099-10-12T08:00:00"),
  effectiveEndAt: brt("2099-10-14T18:00:00"),
  description: "Evento",
  image: { url: "https://img" },
  memberIds: ["u1", "u2"],
  organizerIds: ["u1"],
  settings: { evaluation: { sessionMode: "free" as const } },
});

const assignment = (overrides: Record<string, unknown> = {}) => ({
  _id: "fa1",
  projectId: "p1",
  formId: "f1",
  accessMode: "restricted",
  restrictedToSessionPeriod: true,
  relativeWeight: null,
  gradedEvaluators: [{ userId: "u2", name: "Ana", scheduledAt: brt("2099-10-12T10:00:00") }],
  ...overrides,
});

const session = (overrides: Record<string, unknown> = {}) => ({
  _id: "s1",
  startsAt: brt("2099-10-12T09:00:00"),
  endsAt: brt("2099-10-12T12:00:00"),
  orphaned: false,
  ...overrides,
});

const codes = (issues: { code: string; severity: string }[]) => issues.map((i) => `${i.severity}:${i.code}`);

describe("computeEventReadiness — conflito de interesse", () => {
  beforeEach(() => {
    state.assignments = [assignment({ gradedEvaluators: [{ userId: "u2", name: "Ana", scheduledAt: null }] })];
    state.sessionAssignments = [];
    state.sessions = [];
    state.orphaned = [];
    state.conflicts = new Set();
  });

  it("sem conflito não bloqueia", async () => {
    const result = await computeEventReadiness(event());

    expect(codes(result.issues)).not.toContain("blocker:evaluator_is_project_member");
  });

  it("avaliador integrante do grupo bloqueia e aponta avaliador e projeto", async () => {
    state.conflicts = new Set(["p1:u2"]);

    const result = await computeEventReadiness(event());
    const issue = result.issues.find((i) => i.code === "evaluator_is_project_member");

    expect(result.canPublish).toBe(false);
    expect(issue).toMatchObject({ severity: "blocker", meta: { fixTarget: "form_assignments", count: 1 } });
    expect(issue?.message).toContain("1 avaliador é integrante do grupo do projeto que avaliaria");
    expect(issue?.meta.items).toEqual([{ id: "p1:u2", name: "Ana", detail: "Projeto Solar" }]);
  });
});

describe("computeEventReadiness — formulário sem nota (aviso informativo)", () => {
  beforeEach(() => {
    state.assignments = [assignment({ gradedEvaluators: [{ userId: "u2", name: "Ana", scheduledAt: null }] })];
    state.sessionAssignments = [];
    state.sessions = [];
    state.orphaned = [];
    state.conflicts = new Set();
    state.forms = [{ _id: "f1", status: "published", title: "Rubrica", settings: { evaluation: { scoringMode: "enabled" } } }];
  });

  it("formulário com nota (calculada) não avisa", async () => {
    const result = await computeEventReadiness(event());
    expect(codes(result.issues)).not.toContain("warning:forms_without_grade");
  });

  it("nota manual (opt-in do organizador) também conta como nota — não avisa", async () => {
    state.forms = [{ _id: "f1", status: "published", title: "Rubrica", settings: { evaluation: { scoringMode: "none", requireManualFinalGrade: true } } }];
    const result = await computeEventReadiness(event());
    expect(codes(result.issues)).not.toContain("warning:forms_without_grade");
  });

  it("formulário sem nota avisa com o nome, mas NÃO bloqueia a publicação", async () => {
    state.forms = [{ _id: "f1", status: "published", title: "Feedback livre", settings: { evaluation: { scoringMode: "none" } } }];

    const result = await computeEventReadiness(event());
    const issue = result.issues.find((i) => i.code === "forms_without_grade");

    expect(issue).toMatchObject({ severity: "warning", meta: { fixTarget: "forms", count: 1 } });
    expect(issue?.message).toContain("Nenhum formulário vinculado gera nota");
    expect(issue?.meta.items).toEqual([{ id: "f1", name: "Feedback livre" }]);
    expect(result.canPublish).toBe(true);
  });

  it("só alguns sem nota: a mensagem conta quantos e quais ficam fora do ranking", async () => {
    state.assignments = [assignment({ formId: "f1" }), assignment({ _id: "fa2", formId: "f2" })];
    state.forms = [
      { _id: "f1", status: "published", title: "Rubrica", settings: { evaluation: { scoringMode: "enabled" } } },
      { _id: "f2", status: "published", title: "Comentários", settings: { evaluation: { scoringMode: "none" } } },
    ];

    const result = await computeEventReadiness(event());
    const issue = result.issues.find((i) => i.code === "forms_without_grade");

    expect(issue?.message).toContain("1 formulário vinculado não gera nota");
    expect(issue?.meta.items).toEqual([{ id: "f2", name: "Comentários" }]);
  });
});

describe("computeEventReadiness — horário dos avaliadores x janela", () => {
  beforeEach(() => {
    state.assignments = [assignment()];
    state.sessionAssignments = [{ formAssignmentId: "fa1", eventSessionId: "s1" }];
    state.sessions = [session()];
    state.orphaned = [];
    state.conflicts = new Set();
  });

  it("horário dentro da janela da sessão não bloqueia", async () => {
    const result = await computeEventReadiness(event());
    expect(result.canPublish).toBe(true);
    expect(codes(result.issues)).not.toContain("blocker:evaluator_schedule_outside_session");
  });

  it("horário fora da sessão bloqueia e aponta avaliador, projeto e janelas", async () => {
    state.assignments = [
      assignment({
        gradedEvaluators: [
          { userId: "u2", name: "Ana", scheduledAt: brt("2099-10-12T10:00:00") },
          { userId: "u3", name: "Bruno", scheduledAt: brt("2099-10-13T10:00:00") },
        ],
      }),
    ];

    const result = await computeEventReadiness(event());
    const issue = result.issues.find((i) => i.code === "evaluator_schedule_outside_session");

    expect(result.canPublish).toBe(false);
    expect(issue).toMatchObject({ severity: "blocker", meta: { fixTarget: "form_assignments", count: 1 } });
    expect(issue?.message).toContain("1 horário de avaliador marcado fora do período da sessão");
    expect(issue?.meta.items).toEqual([
      {
        id: "fa1:u3",
        name: "Bruno",
        detail: "Projeto Solar · marcado para 13/10 às 10:00 · sessão de 12/10 às 09:00 a 12/10 às 12:00",
      },
    ]);
  });

  it("vínculo na sessão desatualizada não gera o blocker de horário (o de sessão já cobre)", async () => {
    state.sessions = [session({ orphaned: true, startsAt: brt("2099-10-01T09:00:00"), endsAt: brt("2099-10-01T12:00:00") })];
    state.orphaned = [{ _id: "s1", title: "Antiga", date: "2099-10-01" }];

    const result = await computeEventReadiness(event());

    expect(codes(result.issues)).toContain("blocker:sessions_orphaned_assigned");
    expect(codes(result.issues)).not.toContain("blocker:evaluator_schedule_outside_session");
  });

  it("sem sessão designada, horário fora do período do evento bloqueia", async () => {
    state.sessionAssignments = [];
    state.sessions = [];
    state.assignments = [
      assignment({ gradedEvaluators: [{ userId: "u2", name: "Ana", scheduledAt: brt("2099-10-20T10:00:00") }] }),
    ];

    const result = await computeEventReadiness(event());
    const issue = result.issues.find((i) => i.code === "evaluator_schedule_outside_period");

    expect(result.canPublish).toBe(false);
    expect(issue?.severity).toBe("blocker");
    expect(issue?.meta.items?.[0]).toMatchObject({
      id: "fa1:u2",
      detail: "Projeto Solar · marcado para 20/10 às 10:00 · evento de 12/10 a 14/10",
    });
    expect(codes(result.issues)).not.toContain("blocker:evaluator_schedule_outside_session");
  });

  it("sem sessão designada, horário dentro do período do evento não bloqueia", async () => {
    state.sessionAssignments = [];
    state.sessions = [];

    const result = await computeEventReadiness(event());

    expect(result.canPublish).toBe(true);
  });

  it("avaliador sem horário marcado não é verificado", async () => {
    state.assignments = [assignment({ gradedEvaluators: [{ userId: "u2", name: "Ana", scheduledAt: null }] })];
    state.sessions = [session({ startsAt: brt("2099-10-30T09:00:00"), endsAt: brt("2099-10-30T12:00:00") })];

    const result = await computeEventReadiness(event());

    expect(result.canPublish).toBe(true);
  });
});

describe("computeEventReadiness — facts (o que já pode ser avaliado)", () => {
  beforeEach(() => {
    state.assignments = [];
    state.sessionAssignments = [];
    state.sessions = [];
    state.orphaned = [];
    state.conflicts = new Set();
  });

  it("sem vínculos nem sessões, as contagens zeram", async () => {
    const result = await computeEventReadiness(event());

    expect(result.facts).toEqual({ projectCount: 1, assignmentCount: 0, sessionCount: 0 });
  });

  it("conta vínculos e sessões existentes", async () => {
    state.assignments = [assignment()];
    state.sessions = [session()];

    const result = await computeEventReadiness(event());

    expect(result.facts).toEqual({ projectCount: 1, assignmentCount: 1, sessionCount: 1 });
  });
});

describe("computeEventReadiness — inscrições (avisos)", () => {
  beforeEach(() => {
    state.assignments = [];
    state.sessionAssignments = [];
    state.sessions = [];
    state.orphaned = [];
    state.conflicts = new Set();
  });

  const withRegistration = (registration: Record<string, unknown>) => ({
    ...event(),
    settings: { evaluation: { sessionMode: "free" as const }, registration: { enabled: true, ...registration } },
  });

  it("prazo depois do fim do evento avisa (sem bloquear)", async () => {
    const result = await computeEventReadiness(withRegistration({ registrationDeadline: "2099-10-20" }));
    expect(codes(result.issues)).toContain("warning:registration_deadline_after_event");
  });

  it("prazo no último dia do evento não avisa (vale até o fim do dia)", async () => {
    const result = await computeEventReadiness(withRegistration({ registrationDeadline: "2099-10-14" }));
    expect(codes(result.issues)).not.toContain("warning:registration_deadline_after_event");
  });

  it("limite de vagas menor que os membros atuais avisa, com os dois números", async () => {
    const result = await computeEventReadiness(withRegistration({ maxParticipants: 1 }));
    const issue = result.issues.find((i) => i.code === "registration_capacity_below_members");

    expect(issue?.severity).toBe("warning");
    expect(issue?.message).toContain("(1)");
    expect(issue?.message).toContain("(2)");
  });

  it("limite que comporta os membros, ou inscrição desligada: sem aviso", async () => {
    expect(codes((await computeEventReadiness(withRegistration({ maxParticipants: 2 }))).issues)).not.toContain("warning:registration_capacity_below_members");
    expect(codes((await computeEventReadiness(withRegistration({ enabled: false, maxParticipants: 1 }))).issues)).not.toContain("warning:registration_capacity_below_members");
  });
});

describe("computeEventReadiness — sessões designadas (modo \"assigned\")", () => {
  const assignedEvent = () => ({ ...event(), settings: { evaluation: { sessionMode: "assigned" as const } } });

  beforeEach(() => {
    state.sessionAssignments = [];
    state.sessions = [];
    state.orphaned = [];
    state.conflicts = new Set();
  });

  it("vínculo restrito ao período da sessão sem sessão bloqueia", async () => {
    state.assignments = [assignment({ gradedEvaluators: [{ userId: "u2", name: "Ana", scheduledAt: null }] })];
    const result = await computeEventReadiness(assignedEvent());
    expect(codes(result.issues)).toContain("blocker:sessions_unassigned");
  });

  it("vínculo sem restrição de sessão avalia durante o evento e não exige sessão", async () => {
    state.assignments = [
      assignment({ restrictedToSessionPeriod: false, gradedEvaluators: [{ userId: "u2", name: "Ana", scheduledAt: null }] }),
    ];
    const result = await computeEventReadiness(assignedEvent());
    expect(codes(result.issues)).not.toContain("blocker:sessions_unassigned");
  });
});
