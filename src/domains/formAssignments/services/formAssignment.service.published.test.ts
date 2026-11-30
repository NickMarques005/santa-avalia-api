import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Edição de vínculo com o PROJETO PUBLICADO: agenda, modo de acesso e avaliadores seguem editáveis com o evento aberto;
 * peso relativo exige despublicar; evento encerrado trava tudo; quem já iniciou a avaliação não sai. Mongo e efeitos
 * colaterais substituídos — o que se prova é a decisão e o que foi (ou não) gravado/sincronizado.
 */

const OID = (n: number) => n.toString(16).padStart(24, "0");
const EVENT_ID = OID(1);
const PROJECT_ID = OID(2);
const FORM_ID = OID(3);
const ASSIGNMENT_ID = OID(100);
const ANA = OID(10);
const BIA = OID(11);
const CAIO = OID(12);

const SESSION = { startsAt: new Date("2026-10-10T13:00:00.000Z"), endsAt: new Date("2026-10-10T17:00:00.000Z"), orphaned: false };

const state = vi.hoisted(() => ({
  updated: [] as any[],
  project: { name: "Horta Solar", isPublished: true, groupMembers: [] } as any,
  existing: null as any,
  startedIds: [] as string[],
  session: null as any,
  sync: [] as any[],
  activities: [] as any[],
}));

vi.mock("@domains/evaluations/services/evaluatorConflict.service", () => ({ assertEvaluatorsNotInProjectGroup: vi.fn(async () => undefined) }));
vi.mock("@domains/evaluations/services/evaluation.service", () => ({
  syncEvaluationsAfterAssignmentEdit: vi.fn(async (opts: unknown) => {
    state.sync.push(opts);
  }),
}));
vi.mock("../repositories/formAssignment.repository", () => ({
  FormAssignmentRepository: {
    findById: vi.fn(async () => state.existing),
    updateById: vi.fn(async (_id: string, payload: any) => {
      state.updated.push(payload);
      return { ...state.existing, ...payload, _id: ASSIGNMENT_ID };
    }),
  },
}));
vi.mock("@domains/eventSessions/repositories/projectSessionAssignment.repository", () => ({
  ProjectSessionAssignmentRepository: { findByFormAssignmentId: vi.fn(async () => (state.session ? { eventSessionId: OID(50) } : null)) },
}));
vi.mock("@domains/eventSessions/repositories/eventSession.repository", () => ({
  EventSessionRepository: { findById: vi.fn(async () => state.session) },
}));
vi.mock("@domains/evaluations/repositories/evaluations.repository", () => ({
  EvaluationsRepository: { findStartedEvaluatorIdsByFormAssignment: vi.fn(async () => state.startedIds) },
}));
vi.mock("@domains/forms/repositories/form.repository", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@domains/forms/repositories/form.repository")>()),
  findFormByIdSelect: vi.fn(async () => ({ title: "Rubrica" })),
}));
vi.mock("@domains/projects/repositories/project.repository", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@domains/projects/repositories/project.repository")>()),
  findActiveProjectSelect: vi.fn(async () => ({ ...state.project, _id: PROJECT_ID })),
}));
vi.mock("@utils/helpers/user/resolveUserObjectId.helper", () => ({ resolveUserObjectId: vi.fn(async () => null) }));
vi.mock("@domains/users/repositories/user.repository", () => ({ findUserByUid: vi.fn(async () => null) }));
vi.mock("@domains/activities/services/eventActivity.service", () => ({
  recordEventActivity: vi.fn(async (activity: unknown) => {
    state.activities.push(activity);
  }),
}));
vi.mock("@domains/events/helpers/emitResourceSocket.helper", () => ({ emitResourceSocket: vi.fn() }));
vi.mock("@domains/events/services/eventMainTasks.service", () => ({ checkAndNotifyMainTaskProgress: vi.fn() }));

import { updateFormAssignmentService } from "./formAssignment.service";

const members = [
  { id: ANA, uid: "uid-ana", name: "Ana Souza", role: "evaluator" },
  { id: BIA, uid: "uid-bia", name: "Bia Lima", role: "evaluator" },
  { id: CAIO, uid: "uid-caio", name: "Caio Reis", role: "evaluator" },
] as any[];

const OPEN_EVENT = { name: "Feira", status: "in_progress", period: { startDate: "2026-10-10", endDate: "2026-10-10", timezone: "UTC" } };
const edit = (updates: Parameters<typeof updateFormAssignmentService>[2], event: any = OPEN_EVENT) =>
  updateFormAssignmentService(ASSIGNMENT_ID, EVENT_ID, updates, members, "uid-org", event);

beforeEach(() => {
  state.updated = [];
  state.sync = [];
  state.activities = [];
  state.startedIds = [];
  state.session = SESSION;
  state.project = { name: "Horta Solar", isPublished: true, groupMembers: [] };
  state.existing = {
    _id: ASSIGNMENT_ID,
    eventId: EVENT_ID,
    projectId: PROJECT_ID,
    formId: FORM_ID,
    accessMode: "restricted",
    restrictedToSessionPeriod: true,
    relativeWeight: 60,
    gradedEvaluators: [
      { userId: ANA, name: "Ana Souza", scheduledAt: new Date("2026-10-10T14:00:00.000Z") },
      { userId: BIA, name: "Bia Lima", scheduledAt: null },
    ],
  };
});

describe("projeto publicado — o que continua livre", () => {
  it("mudar o horário de um avaliador grava e sincroniza as avaliações", async () => {
    await edit({ gradedEvaluators: [{ userId: ANA, scheduledAt: "2026-10-10T15:30:00.000Z" }, { userId: BIA }] });

    expect(state.updated).toHaveLength(1);
    expect(state.sync).toHaveLength(1);
    expect(state.sync[0]).toMatchObject({
      event: { id: EVENT_ID, name: "Feira", status: "in_progress" },
      assignmentId: ASSIGNMENT_ID,
      hasAddedEvaluators: false,
      removedEvaluatorIds: [],
      rescheduled: [{ evaluatorId: ANA, scheduledAt: new Date("2026-10-10T15:30:00.000Z") }],
    });
  });

  it("a activity descreve o que mudou (antes → depois)", async () => {
    await edit({ gradedEvaluators: [{ userId: ANA, scheduledAt: "2026-10-10T15:30:00.000Z" }, { userId: BIA }] });

    expect(state.activities[0].message).toContain("horário de Ana Souza: 10/10 às 14:00 → 10/10 às 15:30");
  });

  it("trocar modo de acesso e restrição à sessão grava sem tocar nas avaliações", async () => {
    await edit({ accessMode: "open", restrictedToSessionPeriod: false });

    expect(state.updated[0]).toMatchObject({ accessMode: "open", restrictedToSessionPeriod: false });
    expect(state.sync).toHaveLength(0);
  });

  it("adicionar avaliador grava e pede a criação da avaliação dele", async () => {
    await edit({ gradedEvaluators: [{ userId: ANA, scheduledAt: "2026-10-10T14:00:00.000Z" }, { userId: BIA }, { userId: CAIO }] });

    expect(state.sync[0]).toMatchObject({ hasAddedEvaluators: true, removedEvaluatorIds: [], rescheduled: [] });
  });

  it("remover quem NÃO iniciou a avaliação grava e pede a limpeza das pendentes", async () => {
    await edit({ gradedEvaluators: [{ userId: ANA, scheduledAt: "2026-10-10T14:00:00.000Z" }] });

    expect(state.updated).toHaveLength(1);
    expect(state.sync[0]).toMatchObject({ removedEvaluatorIds: [BIA] });
  });

  it("peso relativo IGUAL ao atual (o front manda o form inteiro) não bloqueia", async () => {
    await edit({ relativeWeight: 60, accessMode: "open" });
    expect(state.updated).toHaveLength(1);
  });

  it("evento ainda não iniciado: grava e repassa o status (o sync não cria avaliação nem avisa)", async () => {
    await edit({ accessMode: "open", gradedEvaluators: [{ userId: ANA }, { userId: BIA }, { userId: CAIO }] }, { ...OPEN_EVENT, status: "upcoming" });

    expect(state.updated).toHaveLength(1);
    expect(state.sync[0].event.status).toBe("upcoming");
  });
});

describe("projeto publicado — o que segue travado", () => {
  it("peso relativo diferente ⇒ 409 ASSIGNMENT_STRUCTURE_LOCKED e nada gravado", async () => {
    await expect(edit({ relativeWeight: 40 })).rejects.toMatchObject({ statusCode: 409, code: "ASSIGNMENT_STRUCTURE_LOCKED" });
    expect(state.updated).toHaveLength(0);
  });

  it.each(["completed", "cancelled"])("evento %s ⇒ 409 EVENT_CLOSED_FOR_ASSIGNMENT_EDIT", async (status) => {
    await expect(edit({ accessMode: "open" }, { ...OPEN_EVENT, status })).rejects.toMatchObject({
      statusCode: 409,
      code: "EVENT_CLOSED_FOR_ASSIGNMENT_EDIT",
    });
    expect(state.updated).toHaveLength(0);
  });

  it("remover quem já iniciou/concluiu ⇒ 409 com o nome, nada gravado", async () => {
    state.startedIds = [BIA];

    await expect(edit({ gradedEvaluators: [{ userId: ANA, scheduledAt: "2026-10-10T14:00:00.000Z" }] })).rejects.toMatchObject({
      statusCode: 409,
      code: "EVALUATOR_HAS_STARTED_EVALUATION",
      message: expect.stringContaining("Bia Lima"),
    });
    expect(state.updated).toHaveLength(0);
    expect(state.sync).toHaveLength(0);
  });

  it("modo restrito sem avaliador ⇒ 400", async () => {
    await expect(edit({ gradedEvaluators: [] })).rejects.toMatchObject({ statusCode: 400, code: "RESTRICTED_ASSIGNMENT_NEEDS_EVALUATOR" });
    await expect(edit({ accessMode: "restricted", gradedEvaluators: [] })).rejects.toMatchObject({ statusCode: 400 });
    expect(state.updated).toHaveLength(0);
  });

  it("aberto sem avaliador é permitido", async () => {
    await edit({ accessMode: "open", gradedEvaluators: [] });
    expect(state.updated).toHaveLength(1);
  });
});

describe("projeto publicado — janela do horário", () => {
  it("horário novo fora da sessão ⇒ 400 SCHEDULE_OUTSIDE_WINDOW com o nome", async () => {
    await expect(edit({ gradedEvaluators: [{ userId: ANA, scheduledAt: "2026-10-10T19:00:00.000Z" }, { userId: BIA }] })).rejects.toMatchObject({
      statusCode: 400,
      code: "SCHEDULE_OUTSIDE_WINDOW",
      message: expect.stringContaining("Ana Souza"),
    });
    expect(state.updated).toHaveLength(0);
  });

  it("horário que JÁ estava fora da janela (sessão mudou) não bloqueia editar outra coisa", async () => {
    state.existing.gradedEvaluators[0].scheduledAt = new Date("2026-10-10T20:00:00.000Z"); // fora da sessão 13–17h

    await edit({ gradedEvaluators: [{ userId: ANA, scheduledAt: "2026-10-10T20:00:00.000Z" }, { userId: BIA }, { userId: CAIO }] });

    expect(state.updated).toHaveLength(1);
  });

  it("sem sessão designada vale o período do evento (só a data)", async () => {
    state.session = null;

    await expect(edit({ gradedEvaluators: [{ userId: ANA, scheduledAt: "2026-10-12T14:00:00.000Z" }, { userId: BIA }] })).rejects.toMatchObject({
      code: "SCHEDULE_OUTSIDE_WINDOW",
    });
    await edit({ gradedEvaluators: [{ userId: ANA, scheduledAt: "2026-10-10T23:00:00.000Z" }, { userId: BIA }] });
    expect(state.updated).toHaveLength(1);
  });

  it("sessão só informativa (restrictedToSessionPeriod=false) cai no período do evento", async () => {
    await edit({ restrictedToSessionPeriod: false, gradedEvaluators: [{ userId: ANA, scheduledAt: "2026-10-10T20:00:00.000Z" }, { userId: BIA }] });
    expect(state.updated).toHaveLength(1);
  });
});

describe("projeto NÃO publicado", () => {
  it("nenhuma das travas novas se aplica e nada é sincronizado", async () => {
    state.project = { name: "Horta Solar", isPublished: false, groupMembers: [] };

    await edit({ relativeWeight: 40, gradedEvaluators: [{ userId: ANA, scheduledAt: "2026-10-10T19:00:00.000Z" }] }, { ...OPEN_EVENT, status: "completed" });

    expect(state.updated).toHaveLength(1);
    expect(state.sync).toHaveLength(0);
  });
});
