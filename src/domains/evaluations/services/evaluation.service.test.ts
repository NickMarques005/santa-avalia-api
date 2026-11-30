import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Autosave/submit/gestão com o Mongo e o Socket.IO SUBSTITUÍDOS. Prova as regras das Fases 3a/4a-1:
 *  - a guarda de evento (só `in_progress` aceita; encerrado/cancelado/arquivado/não iniciado → 409);
 *  - a guarda de estado da avaliação (status terminal e descartada são imutáveis para o avaliador);
 *  - lock/unlock/no-show só com o evento em andamento;
 *  - o socket do autosave: a room do evento nunca recebe respostas, só o avaliador recebe o payload completo.
 */

const SECRET = "RESPOSTA-SECRETA";
const EVALUATOR_ID = "507f1f77bcf86cd799439011";

const state = vi.hoisted(() => ({
  evaluation: null as Record<string, any> | null,
  event: null as Record<string, any> | null,
  managedEvent: null as Record<string, any> | null,
  form: null as Record<string, any> | null,
  submitCalls: [] as any[],
  conflicts: new Set<string>(),
  submitConflict: false,
  assignments: [] as any[],
  created: [] as any[],
  restrictions: [] as any[],
  sessionAssignments: [] as any[],
  sessions: [] as any[],
  projectPublished: true,
  eventLookups: 0,
  managementCalls: [] as string[],
  unlockArgs: [] as (string | undefined)[],
  discardCalls: [] as { id: string; byId: unknown; reason?: string }[],
  requesterOid: "507f1f77bcf86cd799439011" as string, // quem chama (por padrão, o próprio avaliador)
  dispatched: [] as any[],
  updateCalls: [] as unknown[],
  pagedCalls: [] as any[],
  notStarted: [] as any[],
  roomEmits: [] as { eventId: string; subType: string; data: any }[],
  userEmits: [] as { room: string; event: string; data: any }[],
  progressCalls: [] as string[],
  staleCalls: [] as { eventId: string | null | undefined; projectId: string }[],
  syncDeleted: [] as { assignmentId: string; evaluatorIds: string[] }[],
  syncScheduleUpdates: [] as { assignmentId: string; evaluatorId: string; scheduledAt: Date | null }[],
  syncUpdatedDocs: [] as any[], // o que `updateScheduledAt…` devolve (avaliações ainda abertas do avaliador)
  presentation: null as Record<string, any> | null,
}));

vi.mock("@domains/presentations/helpers/presentationEvaluationAccess.helper", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadPresentationEvaluationContext: vi.fn(async () => state.presentation),
}));

vi.mock("../models/evaluation.model", () => ({
  EvaluationModel: { findById: vi.fn(async () => state.evaluation) },
}));

// Por padrão o avaliador é membro do evento (`memberIds`); os testes de "saiu do evento" sobrescrevem.
vi.mock("@domains/events/models/event.model", () => ({
  AcademicEventModel: {
    find: vi.fn(() => ({ select: () => ({ lean: () => ({ exec: async () => [{ _id: "event-1", name: "Feira de Ciências", effectiveEndAt: new Date("2026-10-10T18:00:00.000Z") }] }) }) })),
    findById: vi.fn(() => {
      state.eventLookups += 1;
      const event = state.event && { memberIds: ["507f1f77bcf86cd799439011"], organizerIds: [], ...state.event };
      // `.lean()` é aguardado direto em `createEvaluationsForProject` e via `.exec()` nas guardas — o mock serve aos dois.
      return { select: () => ({ lean: () => Object.assign(Promise.resolve(event), { exec: async () => event }) }) };
    }),
  },
}));

// Conflito de interesse: as consultas ao Mongo são testadas à parte (evaluatorConflict.service.test.ts) — aqui só a ligação.
vi.mock("./evaluatorConflict.service", async () => {
  const { ConflictError } = await import("@utils/errors");
  return {
    loadConflictedPairs: vi.fn(async () => state.conflicts),
    assertEvaluatorNotInProjectGroup: vi.fn(async () => {
      if (state.submitConflict) throw new ConflictError("conflito de interesse", "EVALUATOR_IS_PROJECT_MEMBER");
    }),
  };
});

vi.mock("@utils/helpers/user/resolveUserObjectId.helper", () => ({
  resolveUserObjectId: vi.fn(async () => state.requesterOid),
}));

// Gestão (lock/unlock/no-show): o evento vem de `getEventWithMembers` e a permissão é liberada — o que se testa é a guarda de estado do evento.
vi.mock("@domains/events/helpers/loadEventWithMembers.helper", () => ({ getEventWithMembers: vi.fn(async () => state.managedEvent) }));
vi.mock("@domains/events/helpers/checkEventPermission.helper", () => ({ checkEventPermission: vi.fn(() => true) }));
// Efeitos colaterais pós-ação (activity/socket) rodam sem Mongo.
// `vi.mock` é içado acima de qualquer `const` comum — o helper das cadeias `.find().select().lean().exec()` precisa ser içado junto.
const { chainFind } = vi.hoisted(() => ({
  chainFind: (rows: unknown[]) => () => ({ select: () => ({ lean: () => ({ exec: async () => rows }) }) }),
}));

vi.mock("@domains/projects/models/project.model", () => ({
  ProjectModel: {
    findById: vi.fn(() => ({ select: () => ({ lean: async () => ({ name: "Projeto" }) }) })),
    find: vi.fn(chainFind([{ _id: "project-1", name: "Projeto" }])),
    exists: vi.fn(async () => (state.projectPublished ? { _id: "project-1" } : null)),
  },
}));
vi.mock("@domains/users/models/user.model", () => ({
  UserModel: { find: vi.fn(chainFind([{ _id: "507f1f77bcf86cd799439011", name: "Avaliador" }])) },
}));
// `.lean()` direto = o formulário completo do submit; `.select().lean()` = só o título (activity pós-ação).
vi.mock("@domains/forms/models/form.model", () => ({
  FormModel: {
    findById: vi.fn(() => ({
      lean: async () => state.form,
      select: () => ({ lean: async () => ({ title: "Formulário" }) }),
    })),
    find: vi.fn(chainFind([{ _id: "form-1", title: "Formulário" }])),
  },
}));
vi.mock("@domains/users/repositories/user.repository", () => ({
  findUserByUid: vi.fn(async () => null),
  findUsersByIdsSelect: vi.fn(async () => [{ _id: "507f1f77bcf86cd799439011", name: "Avaliador" }]),
  findUserIdsByName: vi.fn(async () => []),
}));
// Leituras de outros domínios passam pelos repositories donos.
vi.mock("@domains/events/repositories/eventCore.repository", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@domains/events/repositories/eventCore.repository")>()),
  findEventsByIdsSelect: vi.fn(async () => [{ _id: "event-1", name: "Feira de Ciências", effectiveEndAt: new Date("2026-10-10T18:00:00.000Z") }]),
  findEventByIdSelect: vi.fn(async () => {
    state.eventLookups += 1;
    return state.event && { memberIds: ["507f1f77bcf86cd799439011"], organizerIds: [], ...state.event };
  }),
}));
vi.mock("@domains/projects/repositories/project.repository", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@domains/projects/repositories/project.repository")>()),
  findProjectsByIdsSelect: vi.fn(async () => [{ _id: "project-1", name: "Projeto" }]),
  findProjectByIdSelect: vi.fn(async () => ({ name: "Projeto" })),
  isProjectPublished: vi.fn(async () => (state.projectPublished ? { _id: "project-1" } : null)),
  findProjectIdsByName: vi.fn(async () => []),
}));
// Doc completo = o formulário do submit; com projeção = só o título (activity pós-ação).
vi.mock("@domains/forms/repositories/form.repository", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@domains/forms/repositories/form.repository")>()),
  findFormByIdAnyStateLean: vi.fn(async () => state.form),
  findFormByIdSelect: vi.fn(async () => ({ title: "Formulário" })),
  findFormsByIdsSelect: vi.fn(async () => [{ _id: "form-1", title: "Formulário" }]),
}));
vi.mock("@domains/activities/services/eventActivity.service", () => ({ recordEventActivity: vi.fn(async () => undefined) }));
// Materialização (bulk do event-start): vínculos vêm do estado do teste; sem sessões designadas.
vi.mock("@domains/formAssignments/repositories/formAssignment.repository", () => ({
  FormAssignmentRepository: {
    findRawByEvent: vi.fn(async () => state.assignments),
    findByProject: vi.fn(async () => state.assignments),
    findPublishedProjectIds: vi.fn(async () => new Set(["project-1"])),
    findRestrictionByIds: vi.fn(async () => state.restrictions),
  },
}));
vi.mock("@domains/eventSessions/repositories/projectSessionAssignment.repository", () => ({
  ProjectSessionAssignmentRepository: { findByFormAssignmentIds: vi.fn(async () => state.sessionAssignments) },
}));
vi.mock("@domains/eventSessions/repositories/eventSession.repository", () => ({
  EventSessionRepository: { findByIds: vi.fn(async () => state.sessions) },
}));
vi.mock("@domains/notifications/services/notification.service", () => ({
  NotificationService: {
    dispatchNotification: vi.fn(async (data: any) => {
      state.dispatched.push(data);
    }),
  },
}));

vi.mock("../repositories/evaluations.repository", () => ({
  EvaluationsRepository: {
    createManyEvaluations: vi.fn(async (payloads: any[]) => {
      state.created.push(...payloads);
      return payloads.map((payload, index) => ({ ...payload, _id: `eval-new-${index}` }));
    }),
    deleteNonStartedByFormAssignmentAndEvaluators: vi.fn(async (assignmentId: string, evaluatorIds: string[]) => {
      state.syncDeleted.push({ assignmentId, evaluatorIds });
      return evaluatorIds.length;
    }),
    updateScheduledAtByFormAssignmentAndEvaluator: vi.fn(async (assignmentId: string, evaluatorId: string, scheduledAt: Date | null) => {
      state.syncScheduleUpdates.push({ assignmentId, evaluatorId, scheduledAt });
      return state.syncUpdatedDocs.filter((doc) => doc.evaluatorId === evaluatorId);
    }),
    findEvaluationById: vi.fn(async () => state.evaluation),
    findNotStartedForFilter: vi.fn(async () => state.notStarted),
    findEvaluationsPaged: vi.fn(async (opts: any) => {
      state.pagedCalls.push(opts);
      return {
      items: [{ ...state.evaluation, _id: "eval-1" }],
      total: 1,
      page: 1,
      limit: 20,
      totalPages: 1,
      };
    }),
    discardEvaluation: vi.fn(async (id: string, byId: unknown, reason?: string) => {
      state.managementCalls.push("discard");
      state.discardCalls.push({ id, byId, reason });
      return {
        ...state.evaluation,
        id: "eval-1",
        discarded: true,
        discardedAt: new Date(),
        discardedById: byId,
        discardReason: reason?.trim() || null,
      };
    }),
    restoreDiscardedEvaluation: vi.fn(async () => {
      state.managementCalls.push("restore");
      return { ...state.evaluation, id: "eval-1", discarded: false, discardedAt: null, discardedById: null, discardReason: null };
    }),
    submitEvaluation: vi.fn(async (_id: string, updates: any) => {
      state.submitCalls.push(updates);
      return { ...state.evaluation, id: "eval-1", status: "completed", ...updates };
    }),
    lockEvaluation: vi.fn(async () => {
      state.managementCalls.push("lock");
      return { ...state.evaluation, id: "eval-1", lockedAt: new Date() };
    }),
    relockIfFormRevisionPaused: vi.fn(async () => null),
    unlockEvaluation: vi.fn(async (_id: string, reopenTo?: string) => {
      state.managementCalls.push("unlock");
      state.unlockArgs.push(reopenTo);
      return { ...state.evaluation, id: "eval-1", lockedAt: null, status: reopenTo ?? state.evaluation?.status };
    }),
    setEvaluationNoShow: vi.fn(async () => {
      state.managementCalls.push("no-show");
      return { ...state.evaluation, id: "eval-1", status: "no_show" };
    }),
    updateEvaluationAnswers: vi.fn(async (_id: string, updates: any) => {
      state.updateCalls.push(updates);
      return {
        ...state.evaluation,
        id: "eval-1",
        evaluatorId: EVALUATOR_ID,
        projectId: "project-1",
        formAssignmentId: "fa-1",
        status: updates.status ?? state.evaluation?.status,
        answers: updates.answers ?? [],
        generalFeedback: updates.generalFeedback,
        updatedAt: "2026-10-10T12:00:00.000Z",
      };
    }),
  },
}));

vi.mock("@domains/events/helpers/emitResourceSocket.helper", () => ({
  emitResourceSocket: vi.fn((eventId: string, _type: string, subType: string, _id: string, _by: string, data: any) => {
    state.roomEmits.push({ eventId, subType, data });
  }),
}));
vi.mock("@domains/events/services/eventProgress.service", () => ({
  scheduleEventProgress: vi.fn((eventId: string) => {
    state.progressCalls.push(eventId);
  }),
}));
vi.mock("@resources/socket", () => ({ getSocketIO: () => ({}) }));
// Conquistas do checklist do evento: testadas à parte (eventMainTasks.service.test.ts) — aqui só a ligação "1º envio ⇒ checa".
vi.mock("@domains/events/services/eventMainTasks.service", () => ({ checkMainTaskProgressIfPending: vi.fn(async () => undefined) }));
// A consolidação é testada à parte (consolidation.service.test.ts) — aqui só a ligação "mudou a média ⇒ marca defasado".
vi.mock("./consolidation.service", () => ({
  markResultStale: vi.fn(async (eventId: string | null | undefined, projectId: string) => {
    state.staleCalls.push({ eventId, projectId });
  }),
}));
vi.mock("@resources/socket/utils/emit", () => ({
  emitToRoom: vi.fn((_io: unknown, room: string, event: string, data: any) => {
    state.userEmits.push({ room, event, data });
  }),
}));

import { conflictKey } from "../utils/evaluatorConflict.helper";
import {
  bulkCreateEvaluationsForEvent,
  createEvaluationsForProject,
  discardEvaluationService,
  getEvaluationByIdService,
  listMyEvaluationsService,
  lockEvaluationService,
  markNoShowService,
  restoreDiscardedEvaluationService,
  undoNoShowService,
  submitEvaluationService,
  syncEvaluationsAfterAssignmentEdit,
  unlockEvaluationService,
  updateEvaluationAnswersService,
} from "./evaluation.service";
import { checkMainTaskProgressIfPending } from "@domains/events/services/eventMainTasks.service";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";
import { EvaluationsRepository } from "../repositories/evaluations.repository";

const answers = [{ questionId: "q1", sectionId: "s1", questionType: "text", answer: SECRET }];

beforeEach(() => {
  state.evaluation = {
    _id: "eval-1",
    contextType: "event",
    eventId: "event-1",
    evaluatorId: EVALUATOR_ID,
    formId: "form-1",
    projectId: "project-1",
    // sem formAssignmentId: pula a checagem de janela de sessão (outra regra, já testada à parte)
    formAssignmentId: null,
    status: "in_progress",
    answers: [],
    lockedAt: null,
  };
  state.event = { status: "in_progress", isArchived: false, isDeleted: false };
  state.managedEvent = { id: "event-1", name: "Feira de Ciências", status: "in_progress", isArchived: false };
  state.managementCalls = [];
  state.unlockArgs = [];
  state.discardCalls = [];
  state.conflicts = new Set();
  state.submitConflict = false;
  state.assignments = [];
  state.created = [];
  state.restrictions = [];
  state.sessionAssignments = [];
  state.sessions = [];
  state.projectPublished = true;
  state.requesterOid = EVALUATOR_ID;
  state.dispatched = [];
  state.form = null;
  state.submitCalls = [];
  state.eventLookups = 0;
  state.updateCalls = [];
  state.pagedCalls = [];
  state.notStarted = [];
  state.roomEmits = [];
  state.userEmits = [];
  state.progressCalls = [];
  state.staleCalls = [];
  state.syncDeleted = [];
  state.syncScheduleUpdates = [];
  state.syncUpdatedDocs = [];
});

describe("guarda de evento no autosave/submit", () => {
  it.each([
    ["completed", false, "EVENT_ALREADY_FINISHED"],
    ["cancelled", false, "EVENT_ALREADY_FINISHED"],
    ["in_progress", true, "EVENT_ARCHIVED"],
    ["upcoming", true, "EVENT_ARCHIVED"],
    ["upcoming", false, "EVENT_NOT_IN_PROGRESS"],
    ["draft", false, "EVENT_NOT_IN_PROGRESS"],
  ])("evento %s (arquivado=%s) → 409 %s e nada é gravado", async (status, isArchived, code) => {
    state.event = { status, isArchived, isDeleted: false };

    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).rejects.toMatchObject({ statusCode: 409, code });
    expect(state.updateCalls).toHaveLength(0);
    expect(state.roomEmits).toHaveLength(0);
  });

  it("o submit passa pela mesma guarda (rejeita antes de carregar o formulário)", async () => {
    state.event = { status: "completed", isArchived: false, isDeleted: false };

    await expect(submitEvaluationService("eval-1", "uid-1", { answers })).rejects.toMatchObject({
      statusCode: 409,
      code: "EVENT_ALREADY_FINISHED",
    });
  });

  it("evento em andamento aceita autosave", async () => {
    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).resolves.toBeDefined();
    expect(state.updateCalls).toHaveLength(1);
  });

  it("evento apagado ou inexistente → 404", async () => {
    state.event = { status: "in_progress", isArchived: false, isDeleted: true };
    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).rejects.toMatchObject({ statusCode: 404 });

    state.event = null;
    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("avaliação de apresentação (sem evento) não consulta evento", async () => {
    state.evaluation = { ...state.evaluation, contextType: "presentation", eventId: null };
    state.presentation = { status: "in_progress", creatorId: "other", participants: [{ userId: EVALUATOR_ID }] };

    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).resolves.toBeDefined();
    expect(state.eventLookups).toBe(0);
  });

  it.each([
    ["draft", "PRESENTATION_NOT_STARTED", 409],
    ["finished", "PRESENTATION_FINISHED", 409],
  ])("apresentação %s não aceita autosave (%s)", async (status, code, statusCode) => {
    state.evaluation = { ...state.evaluation, contextType: "presentation", eventId: null };
    state.presentation = { status, creatorId: EVALUATOR_ID, participants: [] };
    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).rejects.toMatchObject({ code, statusCode });
  });

  it("quem saiu da apresentação não edita (403)", async () => {
    state.evaluation = { ...state.evaluation, contextType: "presentation", eventId: null };
    state.presentation = { status: "in_progress", creatorId: "other", participants: [{ userId: "other" }] };
    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).rejects.toMatchObject({
      code: "EVALUATOR_NOT_PRESENTATION_MEMBER",
      statusCode: 403,
    });
  });

  it("evento encerrado é a causa informada mesmo com a avaliação bloqueada", async () => {
    state.evaluation = { ...state.evaluation, lockedAt: new Date() };
    state.event = { status: "completed", isArchived: false, isDeleted: false };

    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).rejects.toMatchObject({ code: "EVENT_ALREADY_FINISHED" });
  });
});

describe("guarda de estado da avaliação no autosave/submit", () => {
  it.each([
    ["completed", "EVALUATION_NOT_EDITABLE"],
    ["no_show", "EVALUATION_NOT_EDITABLE"],
    ["not_evaluated", "EVALUATION_NOT_EDITABLE"],
  ])("avaliação %s → 409 %s no autosave e no submit, sem gravar nem emitir", async (status, code) => {
    state.evaluation = { ...state.evaluation, status };

    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).rejects.toMatchObject({
      statusCode: 409,
      code,
      details: { status },
    });
    await expect(submitEvaluationService("eval-1", "uid-1", { answers })).rejects.toMatchObject({ statusCode: 409, code });
    expect(state.updateCalls).toHaveLength(0);
    expect(state.roomEmits).toHaveLength(0);
    expect(state.progressCalls).toEqual([]);
  });

  it("avaliação descartada → 409 EVALUATION_DISCARDED mesmo em andamento", async () => {
    state.evaluation = { ...state.evaluation, discarded: true };

    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).rejects.toMatchObject({
      statusCode: 409,
      code: "EVALUATION_DISCARDED",
    });
    expect(state.updateCalls).toHaveLength(0);
  });

  it("a causa 'evento encerrado' vence a de estado (avaliação enviada num evento já encerrado)", async () => {
    state.evaluation = { ...state.evaluation, status: "completed" };
    state.event = { status: "completed", isArchived: false, isDeleted: false };

    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).rejects.toMatchObject({ code: "EVENT_ALREADY_FINISHED" });
  });

  it("o estado terminal vence o bloqueio manual (a avaliação já enviada não precisa de desbloqueio, e sim de reabertura)", async () => {
    state.evaluation = { ...state.evaluation, status: "completed", lockedAt: new Date() };

    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).rejects.toMatchObject({ code: "EVALUATION_NOT_EDITABLE" });
  });

  it.each(["scheduled", "available", "in_progress"])("avaliação %s segue editável", async (status) => {
    state.evaluation = { ...state.evaluation, status };

    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).resolves.toBeDefined();
    expect(state.updateCalls).toHaveLength(1);
  });
});

describe("lógica condicional no envio", () => {
  const choice = (id: string, order: number, extra: Record<string, unknown> = {}) => ({
    type: "question",
    id,
    order,
    questionType: "multiple_choice",
    question: id,
    isRequired: true,
    options: [{ id: "yes" }, { id: "no" }],
    ...extra,
  });
  const reply = (questionId: string, answer: unknown, sectionId = "s1") => ({ questionId, sectionId, questionType: "multiple_choice", answer });
  const justify = choice("why", 1, {
    questionType: "long_text",
    options: undefined,
    conditional: { visibleIf: { match: "all", conditions: [{ questionId: "ok", operator: "equals", value: "no" }] } },
  });

  beforeEach(() => {
    state.form = { sections: [{ id: "s1", order: 0, content: [choice("ok", 0), justify] }], settings: { evaluation: { scoringMode: "none" } } };
  });

  it("pergunta oculta obrigatória não bloqueia o envio", async () => {
    await expect(submitEvaluationService("eval-1", "uid-1", { answers: [reply("ok", "yes")] })).resolves.toBeDefined();
  });

  it("pergunta visível obrigatória sem resposta bloqueia", async () => {
    await expect(submitEvaluationService("eval-1", "uid-1", { answers: [reply("ok", "no")] })).rejects.toMatchObject({ statusCode: 400 });
    expect(state.submitCalls).toHaveLength(0);
  });

  it("descarta a resposta de pergunta que ficou oculta", async () => {
    const stale = { questionId: "why", sectionId: "s1", questionType: "long_text", answer: "texto antigo" };

    await submitEvaluationService("eval-1", "uid-1", { answers: [reply("ok", "yes"), stale] });

    expect(state.submitCalls[0].answers.map((a: { questionId: string }) => a.questionId)).toEqual(["ok"]);
  });

  it("submit antecipado: obrigatórias das seções seguintes não bloqueiam e suas respostas são descartadas", async () => {
    state.form = {
      sections: [
        { id: "s1", order: 0, content: [choice("ok", 0)], flow: { default: { type: "submit" } } },
        { id: "s2", order: 1, content: [choice("later", 0)] },
      ],
      settings: { evaluation: { scoringMode: "none" } },
    };

    await submitEvaluationService("eval-1", "uid-1", { answers: [reply("ok", "yes"), reply("later", "no", "s2")] });

    expect(state.submitCalls[0].answers.map((a: { questionId: string }) => a.questionId)).toEqual(["ok"]);
  });
});

describe("nota final no envio (por modo)", () => {
  const ratingQuestion = {
    type: "question",
    id: "q1",
    order: 0,
    questionType: "rating",
    question: "Nota geral",
    scale: { max: 5 },
    weight: { enabled: true, percentage: 100, maxPoints: 10, scoringType: "auto" },
  };
  const manualQuestion = { ...ratingQuestion, id: "m1", questionType: "long_text", question: "Originalidade", weight: { ...ratingQuestion.weight, scoringType: "manual" } };
  const formWith = (evaluation: Record<string, unknown>, content: unknown[] = [ratingQuestion]) => ({
    sections: [{ id: "s1", order: 0, content, weight: { enabled: true, percentage: 100, maxPoints: 10 * content.length } }],
    settings: { evaluation },
  });
  const rating = (value: number) => ({ questionId: "q1", sectionId: "s1", questionType: "rating", answer: value });

  it("none: grava finalGrade/finalPercentage/gradeSource null mesmo com nota no input", async () => {
    state.form = formWith({ scoringMode: "none" });

    await submitEvaluationService("eval-1", "uid-1", { answers: [rating(5)], finalGrade: 9 });

    expect(state.submitCalls).toHaveLength(1);
    expect(state.submitCalls[0]).toMatchObject({ finalGrade: null, finalPercentage: null, gradeSource: null });
  });

  it("manual sem nota ⇒ 400 e nada é gravado", async () => {
    state.form = formWith({ scoringMode: "none", requireManualFinalGrade: true, maxScore: 100 });

    await expect(submitEvaluationService("eval-1", "uid-1", { answers: [] })).rejects.toMatchObject({ statusCode: 400, code: "FINAL_GRADE_REQUIRED" });
    expect(state.submitCalls).toHaveLength(0);
    expect(state.roomEmits).toHaveLength(0);
  });

  it("manual acima do máximo ⇒ 400; dentro, grava a nota e o percentual na escala das settings", async () => {
    state.form = formWith({ scoringMode: "none", requireManualFinalGrade: true, maxScore: 100 });

    await expect(submitEvaluationService("eval-1", "uid-1", { answers: [], finalGrade: 100.5 })).rejects.toMatchObject({
      code: "FINAL_GRADE_OUT_OF_RANGE",
    });
    await submitEvaluationService("eval-1", "uid-1", { answers: [], finalGrade: 87.5 });

    expect(state.submitCalls).toEqual([expect.objectContaining({ finalGrade: 87.5, finalPercentage: 87.5, gradeSource: "manual" })]);
  });

  it("calculado: a nota sai do scoring na escala das settings e o input do cliente é ignorado", async () => {
    state.form = formWith({ scoringMode: "enabled", maxScore: 100 });

    await submitEvaluationService("eval-1", "uid-1", { answers: [rating(4)], finalGrade: 1 });

    expect(state.submitCalls[0]).toMatchObject({ finalGrade: 80, finalPercentage: 80, gradeSource: "calculated" });
  });

  it("calculado com rubrica manual respondida e pendente ⇒ 400 antes de gravar", async () => {
    state.form = formWith({ scoringMode: "enabled" }, [ratingQuestion, manualQuestion]);
    const manualAnswer = { questionId: "m1", sectionId: "s1", questionType: "long_text", answer: "texto" };

    await expect(submitEvaluationService("eval-1", "uid-1", { answers: [rating(5), manualAnswer] })).rejects.toMatchObject({
      statusCode: 400,
      code: "MANUAL_SCORE_PENDING",
    });
    expect(state.submitCalls).toHaveLength(0);
  });

  it("calculado sem nenhuma questão pontuada grava null (não 0)", async () => {
    state.form = {
      sections: [{ id: "s1", order: 0, content: [{ ...ratingQuestion, weight: undefined }] }],
      settings: { evaluation: { scoringMode: "enabled" } },
    };

    await submitEvaluationService("eval-1", "uid-1", { answers: [rating(5)] });

    expect(state.submitCalls[0]).toMatchObject({ finalGrade: null, finalPercentage: null, gradeSource: null });
  });

  it("o resultado devolvido ao avaliador carrega os campos novos", async () => {
    state.form = formWith({ scoringMode: "enabled" });

    const out = await submitEvaluationService("eval-1", "uid-1", { answers: [rating(5)] });

    expect(out).toMatchObject({ status: "completed", finalGrade: 10, finalPercentage: 100, gradeSource: "calculated" });
  });

  it("depois de enviar, checa a conquista \"responses\" do evento (1 chamada; o guard barato fica no serviço de tarefas)", async () => {
    state.form = formWith({ scoringMode: "enabled" });
    vi.mocked(checkMainTaskProgressIfPending).mockClear();

    await submitEvaluationService("eval-1", "uid-1", { answers: [rating(5)] });

    expect(checkMainTaskProgressIfPending).toHaveBeenCalledTimes(1);
    expect(checkMainTaskProgressIfPending).toHaveBeenCalledWith("event-1", "responses", "uid-1");
  });

  it("avaliação de apresentação (sem evento) não checa conquista de evento", async () => {
    state.form = formWith({ scoringMode: "enabled" });
    state.evaluation = { ...state.evaluation, contextType: "presentation", eventId: null };
    state.presentation = { status: "in_progress", creatorId: EVALUATOR_ID, participants: [] };
    vi.mocked(checkMainTaskProgressIfPending).mockClear();

    await submitEvaluationService("eval-1", "uid-1", { answers: [rating(5)] });

    expect(checkMainTaskProgressIfPending).toHaveBeenCalledWith(null, "responses", "uid-1"); // o serviço ignora eventId nulo
  });

  it("comentário geral: gravado por padrão (opcional) e descartado quando o formulário o desliga", async () => {
    state.form = formWith({ scoringMode: "enabled" });
    await submitEvaluationService("eval-1", "uid-1", { answers: [rating(5)], generalFeedback: "Ótimo trabalho" });
    expect(state.submitCalls[0]).toMatchObject({ generalFeedback: "Ótimo trabalho" });

    state.submitCalls.length = 0;
    state.form = formWith({ scoringMode: "enabled", allowGeneralComment: false });
    await submitEvaluationService("eval-1", "uid-1", { answers: [rating(5)], generalFeedback: "Ótimo trabalho" });
    expect(state.submitCalls[0]).toMatchObject({ generalFeedback: "" });
  });
});

describe("ações de gestão exigem evento em andamento", () => {
  const actions = [
    ["lock", (id: string, uid: string) => lockEvaluationService(id, uid)],
    ["unlock", (id: string, uid: string) => unlockEvaluationService(id, uid)],
    ["no-show", (id: string, uid: string) => markNoShowService(id, uid)],
  ] as const;

  it.each(actions)("%s com o evento em andamento passa e grava", async (name, run) => {
    if (name === "unlock") state.evaluation = { ...state.evaluation, lockedAt: new Date() }; // sem bloqueio nem encerramento não há o que desbloquear
    await expect(run("eval-1", "uid-org")).resolves.toBeDefined();
    expect(state.managementCalls).toEqual([name]);
  });

  describe.each(actions)("%s", (name, run) => {
    it.each([
      ["completed", false, "EVENT_ALREADY_FINISHED"],
      ["cancelled", false, "EVENT_ALREADY_FINISHED"],
      ["upcoming", false, "EVENT_NOT_IN_PROGRESS"],
      ["in_progress", true, "EVENT_ARCHIVED"],
    ])(`evento %s (arquivado=%s) → 409 %s e nada é gravado`, async (status, isArchived, code) => {
      state.managedEvent = { id: "event-1", status, isArchived };

      await expect(run("eval-1", "uid-org")).rejects.toMatchObject({ statusCode: 409, code });
      expect(state.managementCalls).toEqual([]);
    });
  });
});

describe("transições de gestão (lock / unlock-reabrir / no-show)", () => {
  const flush = () => new Promise((resolve) => setImmediate(resolve));

  describe("unlock", () => {
    it("só bloqueio manual (avaliação em andamento): remove o bloqueio, não reabre e não avisa o avaliador", async () => {
      state.evaluation = { ...state.evaluation, status: "in_progress", lockedAt: new Date() };

      await unlockEvaluationService("eval-1", "uid-org");
      await flush();

      expect(state.unlockArgs).toEqual([undefined]);
      expect(state.dispatched).toHaveLength(0);
    });

    it("pausada pela revisão do form ⇒ recusa (FORM_REVISION_PAUSED) e não mexe na avaliação", async () => {
      state.evaluation = { ...state.evaluation, status: "in_progress", lockedAt: new Date(), lockReason: "form_revision" };

      await expect(unlockEvaluationService("eval-1", "uid-org")).rejects.toMatchObject({ statusCode: 409, code: "FORM_REVISION_PAUSED" });
      expect(state.unlockArgs).toHaveLength(0);
    });

    it("bloqueio manual com a revisão pausando ⇒ sai do manual e segue na pausa (o retorno já vem pausado)", async () => {
      state.evaluation = { ...state.evaluation, status: "in_progress", lockedAt: new Date(), lockReason: "manual" };
      const paused = { ...state.evaluation, id: "eval-1", lockedAt: new Date(), lockReason: "form_revision" };
      vi.mocked(EvaluationsRepository.relockIfFormRevisionPaused).mockResolvedValueOnce(paused as any);

      const out = await unlockEvaluationService("eval-1", "uid-org");

      expect(state.unlockArgs).toEqual([undefined]);
      expect(vi.mocked(EvaluationsRepository.relockIfFormRevisionPaused).mock.calls.at(-1)?.[0]).toMatchObject({ lockedAt: null });
      expect(out.lockReason).toBe("form_revision");
    });

    it("completed ⇒ REABRE em in_progress (a nota é limpa no repositório) e avisa o avaliador (#17)", async () => {
      state.evaluation = { ...state.evaluation, status: "completed", finalGrade: 9 };

      const out = await unlockEvaluationService("eval-1", "uid-org");
      await flush();

      expect(state.unlockArgs).toEqual(["in_progress"]);
      expect(out.status).toBe("in_progress");
      expect(state.dispatched).toHaveLength(1);
      expect(state.dispatched[0]).toMatchObject({
        userId: EVALUATOR_ID,
        type: "event",
        trigger: "evaluation_reopened",
        content: { eventId: "event-1", eventName: "Feira de Ciências", metadata: { evaluationId: "eval-1", projectId: "project-1" } },
      });
      expect(state.dispatched[0].dedupeKey).toMatch(/^evaluation-reopened:eval-1:\d+$/);
    });

    it("completed E bloqueada ⇒ um único unlock reabre (não exige dois cliques)", async () => {
      state.evaluation = { ...state.evaluation, status: "completed", lockedAt: new Date() };

      await unlockEvaluationService("eval-1", "uid-org");

      expect(state.unlockArgs).toEqual(["in_progress"]);
    });

    it("no_show ⇒ volta a available (a janela de sessão decide na leitura se está aberta) e avisa", async () => {
      state.evaluation = { ...state.evaluation, status: "no_show" };

      await unlockEvaluationService("eval-1", "uid-org");
      await flush();

      expect(state.unlockArgs).toEqual(["available"]);
      expect(state.dispatched).toHaveLength(1);
    });

    it.each([
      ["not_evaluated", {}, "EVALUATION_NOT_REOPENABLE"],
      ["completed", { discarded: true }, "EVALUATION_DISCARDED"],
      ["in_progress", {}, "EVALUATION_NOT_LOCKED"],
      ["available", {}, "EVALUATION_NOT_LOCKED"],
    ])("avaliação %s %j ⇒ 409 %s e nada é gravado nem avisado", async (status, extra, code) => {
      state.evaluation = { ...state.evaluation, status, ...extra };

      await expect(unlockEvaluationService("eval-1", "uid-org")).rejects.toMatchObject({ statusCode: 409, code, details: { status } });
      await flush();

      expect(state.managementCalls).toEqual([]);
      expect(state.dispatched).toHaveLength(0);
    });

    it("falha ao enfileirar o aviso não falha a reabertura (best-effort)", async () => {
      state.evaluation = { ...state.evaluation, status: "completed" };
      const { NotificationService } = await import("@domains/notifications/services/notification.service");
      vi.mocked(NotificationService.dispatchNotification).mockRejectedValueOnce(new Error("redis fora"));
      const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

      await expect(unlockEvaluationService("eval-1", "uid-org")).resolves.toMatchObject({ status: "in_progress" });
      await flush();

      expect(spy).toHaveBeenCalled();
      spy.mockRestore();
    });
  });

  describe("lock", () => {
    it.each(["completed", "no_show", "not_evaluated"])("avaliação %s ⇒ 409 EVALUATION_ALREADY_TERMINAL", async (status) => {
      state.evaluation = { ...state.evaluation, status };

      await expect(lockEvaluationService("eval-1", "uid-org")).rejects.toMatchObject({ statusCode: 409, code: "EVALUATION_ALREADY_TERMINAL" });
      expect(state.managementCalls).toEqual([]);
    });

    it("já bloqueada ⇒ 409 EVALUATION_ALREADY_LOCKED (não sobrescreve quem/quando bloqueou)", async () => {
      state.evaluation = { ...state.evaluation, lockedAt: new Date() };

      await expect(lockEvaluationService("eval-1", "uid-org")).rejects.toMatchObject({ code: "EVALUATION_ALREADY_LOCKED" });
      expect(state.managementCalls).toEqual([]);
    });
  });

  describe("no-show", () => {
    it.each(["completed", "no_show", "not_evaluated"])("avaliação %s ⇒ 409 EVALUATION_ALREADY_TERMINAL (agora com código)", async (status) => {
      state.evaluation = { ...state.evaluation, status };

      await expect(markNoShowService("eval-1", "uid-org")).rejects.toMatchObject({ statusCode: 409, code: "EVALUATION_ALREADY_TERMINAL" });
      expect(state.managementCalls).toEqual([]);
    });

    it.each(["scheduled", "available", "in_progress"])("avaliação %s ⇒ marca ausência (mesmo bloqueada)", async (status) => {
      state.evaluation = { ...state.evaluation, status, lockedAt: new Date() };

      await expect(markNoShowService("eval-1", "uid-org")).resolves.toMatchObject({ status: "no_show" });
      expect(state.managementCalls).toEqual(["no-show"]);
    });
  });
});

describe("janela da sessão no autosave/submit (só impede COMEÇAR)", () => {
  const FA = "fa-1";
  const arrangeSession = (startOffsetMin: number, endOffsetMin: number, restricted = true) => {
    state.evaluation = { ...state.evaluation, formAssignmentId: FA };
    state.restrictions = [{ _id: FA, restrictedToSessionPeriod: restricted }];
    state.sessionAssignments = [{ formAssignmentId: FA, eventSessionId: "s-1" }];
    state.sessions = [{ _id: "s-1", startsAt: new Date(Date.now() + startOffsetMin * 60_000), endsAt: new Date(Date.now() + endOffsetMin * 60_000) }];
  };

  it.each(["scheduled", "available"])("avaliação %s antes da sessão ⇒ 409 EVALUATION_OUTSIDE_SESSION com a janela", async (status) => {
    arrangeSession(30, 90);
    state.evaluation = { ...state.evaluation, status };

    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).rejects.toMatchObject({
      statusCode: 409,
      code: "EVALUATION_OUTSIDE_SESSION",
      details: { reason: "before_session" },
    });
    expect(state.updateCalls).toHaveLength(0);
  });

  it("avaliação não iniciada depois da sessão (atrasada) ⇒ autosave inicia e marca startedLate", async () => {
    arrangeSession(-120, -30);
    state.evaluation = { ...state.evaluation, status: "available" };

    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).resolves.toBeDefined();
    expect(state.updateCalls[0]).toMatchObject({ status: "in_progress", startedLate: true });
  });

  it("começar dentro da janela NÃO marca startedLate", async () => {
    arrangeSession(-10, 50);
    state.evaluation = { ...state.evaluation, status: "available" };

    await updateEvaluationAnswersService("eval-1", "uid-1", { answers });
    expect(state.updateCalls[0]).toMatchObject({ status: "in_progress" });
    expect(state.updateCalls[0]).not.toHaveProperty("startedLate");
  });

  it("enviar direto, sem autosave, depois da sessão ⇒ envia marcado startedLate", async () => {
    arrangeSession(-120, -30);
    state.evaluation = { ...state.evaluation, status: "available" };
    state.form = { sections: [], settings: { evaluation: { scoringMode: "none" } } };

    await submitEvaluationService("eval-1", "uid-1", { answers });
    expect(state.submitCalls[0]).toMatchObject({ startedLate: true });
  });

  it("quem JÁ iniciou (in_progress) continua editando depois que a sessão fecha", async () => {
    arrangeSession(-120, -30);

    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).resolves.toBeDefined();
  });

  it("vínculo sem restrição à sessão, ou dentro da janela, deixa começar", async () => {
    arrangeSession(30, 90, false);
    state.evaluation = { ...state.evaluation, status: "available" };
    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).resolves.toBeDefined();

    arrangeSession(-10, 50, true);
    state.evaluation = { ...state.evaluation, status: "available" };
    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).resolves.toBeDefined();
  });

  it("avaliação bloqueada manualmente responde com o código EVALUATION_LOCKED", async () => {
    state.evaluation = { ...state.evaluation, lockedAt: new Date() };

    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).rejects.toMatchObject({ statusCode: 409, code: "EVALUATION_LOCKED" });
  });
});

describe("avaliador que saiu do evento", () => {
  it.each([
    ["autosave", () => updateEvaluationAnswersService("eval-1", "uid-1", { answers })],
    ["submit", () => submitEvaluationService("eval-1", "uid-1", { answers })],
  ])("%s ⇒ 403 EVALUATOR_NOT_EVENT_MEMBER e nada é gravado", async (_name, run) => {
    state.event = { status: "in_progress", isArchived: false, isDeleted: false, memberIds: ["outro"], organizerIds: [] };

    await expect(run()).rejects.toMatchObject({ statusCode: 403, code: "EVALUATOR_NOT_EVENT_MEMBER" });
    expect(state.updateCalls).toHaveLength(0);
    expect(state.submitCalls).toHaveLength(0);
  });

  it("quem está só em organizerIds ainda é membro", async () => {
    state.event = { status: "in_progress", isArchived: false, isDeleted: false, memberIds: [], organizerIds: [EVALUATOR_ID] };

    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).resolves.toBeDefined();
  });

  it("a causa 'evento encerrado' vence a de membro (mensagem mais útil)", async () => {
    state.event = { status: "completed", isArchived: false, isDeleted: false, memberIds: [], organizerIds: [] };

    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).rejects.toMatchObject({ code: "EVENT_ALREADY_FINISHED" });
  });
});

describe("conflito de interesse no envio", () => {
  it("avaliador integrante do grupo do projeto ⇒ 409 EVALUATOR_IS_PROJECT_MEMBER e nada é gravado", async () => {
    state.form = { sections: [], settings: { evaluation: { scoringMode: "none" } } };
    state.submitConflict = true;

    await expect(submitEvaluationService("eval-1", "uid-1", { answers })).rejects.toMatchObject({
      statusCode: 409,
      code: "EVALUATOR_IS_PROJECT_MEMBER",
    });
    expect(state.submitCalls).toHaveLength(0);
  });

  it("o autosave NÃO paga a consulta de conflito (roda a cada ~1,5 s)", async () => {
    state.submitConflict = true; // se o autosave consultasse, falharia

    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).resolves.toBeDefined();
  });
});

describe("materialização das avaliações (início do evento / projeto publicado)", () => {
  const EVENT_ID = "507f1f77bcf86cd799439022";
  const assignment = (evaluatorIds: string[]) => ({
    _id: "fa-1",
    formId: "form-1",
    projectId: "project-1",
    restrictedToSessionPeriod: false,
    gradedEvaluators: evaluatorIds.map((userId) => ({ userId, scheduledAt: null })),
  });

  it("cria só para quem ainda é membro e não tem conflito de interesse", async () => {
    state.assignments = [assignment(["u-ok", "u-saiu", "u-conflito"])];
    state.event = { status: "in_progress", isArchived: false, isDeleted: false, memberIds: ["u-ok", "u-conflito"], organizerIds: [] };
    state.conflicts = new Set([conflictKey("project-1", "u-conflito")]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const result = await bulkCreateEvaluationsForEvent(EVENT_ID);

    expect(state.created.map((p) => String(p.evaluatorId))).toEqual(["u-ok"]);
    expect(result.createdCount).toBe(1);
    expect(warn).toHaveBeenCalledTimes(2); // um aviso por avaliador pulado
    warn.mockRestore();
  });

  it("organizador (só em organizerIds) recebe avaliação normalmente", async () => {
    state.assignments = [assignment(["u-org"])];
    state.event = { status: "in_progress", isArchived: false, isDeleted: false, memberIds: [], organizerIds: ["u-org"] };

    await bulkCreateEvaluationsForEvent(EVENT_ID);

    expect(state.created.map((p) => String(p.evaluatorId))).toEqual(["u-org"]);
  });

  it("evento não encontrado: a checagem de membro é pulada (só o conflito barra) — não apaga a avaliação de todo mundo", async () => {
    state.assignments = [assignment(["u-ok", "u-conflito"])];
    state.event = null;
    state.conflicts = new Set([conflictKey("project-1", "u-conflito")]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await bulkCreateEvaluationsForEvent(EVENT_ID);

    expect(state.created.map((p) => String(p.evaluatorId))).toEqual(["u-ok"]);
    warn.mockRestore();
  });

  it("sem nenhum vínculo não consulta nada nem cria nada", async () => {
    state.assignments = [];

    await expect(bulkCreateEvaluationsForEvent(EVENT_ID)).resolves.toEqual({ createdCount: 0 });
    expect(state.created).toHaveLength(0);
  });
});

describe("#14 — avaliador designado a projeto publicado com o evento em andamento", () => {
  const EVENT_ID = "507f1f77bcf86cd799439022";
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const assignment = (evaluatorIds: string[]) => ({
    _id: "fa-1",
    formId: "form-1",
    projectId: "project-1",
    restrictedToSessionPeriod: false,
    gradedEvaluators: evaluatorIds.map((userId) => ({ userId })),
  });
  const arrange = (evaluatorIds: string[]) => {
    state.assignments = [assignment(evaluatorIds)];
    state.event = { name: "Feira de Ciências", status: "in_progress", isArchived: false, isDeleted: false, memberIds: evaluatorIds, organizerIds: [] };
  };

  it("cria as avaliações e avisa CADA avaliador designado (trigger evaluation_assigned, com o projeto e o evento)", async () => {
    arrange(["u-1", "u-2"]);

    const result = await createEvaluationsForProject(EVENT_ID, "project-1");
    await flush();

    expect(result.createdCount).toBe(2);
    expect(state.dispatched.map((d) => d.userId).sort()).toEqual(["u-1", "u-2"]);
    expect(state.dispatched[0]).toMatchObject({
      type: "event",
      trigger: "evaluation_assigned",
      message: 'Você foi designado para avaliar **Projeto** em **Feira de Ciências**.',
      content: { eventId: EVENT_ID, eventName: "Feira de Ciências", metadata: { projectId: "project-1" } },
    });
    expect(state.dispatched[0].dedupeKey).toMatch(/^evaluation-assigned:507f1f77bcf86cd799439022:project-1:u-[12]$/);
  });

  it("avisa só quem de fato ganhou avaliação (quem saiu do evento ou tem conflito não é criado nem avisado)", async () => {
    arrange(["u-ok", "u-saiu"]);
    state.event = { ...state.event, memberIds: ["u-ok"] };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await createEvaluationsForProject(EVENT_ID, "project-1");
    await flush();

    expect(state.dispatched.map((d) => d.userId)).toEqual(["u-ok"]);
    warn.mockRestore();
  });

  it.each([
    ["evento que não está em andamento", () => (state.event = { ...state.event, status: "upcoming" })],
    ["projeto não publicado", () => (state.projectPublished = false)],
  ])("%s ⇒ não cria nem avisa", async (_name, tweak) => {
    arrange(["u-1"]);
    tweak();

    await expect(createEvaluationsForProject(EVENT_ID, "project-1")).resolves.toEqual({ createdCount: 0 });
    await flush();

    expect(state.created).toHaveLength(0);
    expect(state.dispatched).toHaveLength(0);
  });

  it("o início do evento (bulk) NÃO usa o #14 — quem tem avaliação já é avisado pelo #9", async () => {
    arrange(["u-1"]);

    await bulkCreateEvaluationsForEvent(EVENT_ID);
    await flush();

    expect(state.created).toHaveLength(1);
    expect(state.dispatched).toHaveLength(0);
  });

  it("falha ao enfileirar o aviso não falha a publicação (as avaliações já foram criadas)", async () => {
    arrange(["u-1"]);
    const { NotificationService } = await import("@domains/notifications/services/notification.service");
    vi.mocked(NotificationService.dispatchNotification).mockRejectedValueOnce(new Error("redis fora"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(createEvaluationsForProject(EVENT_ID, "project-1")).resolves.toEqual({ createdCount: 1 });
    await flush();

    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("descartar / restaurar da consolidação", () => {
  const ORGANIZER_OID = "507f1f77bcf86cd7994390ff";
  beforeEach(() => {
    state.requesterOid = ORGANIZER_OID; // quem descarta é o organizador, não o avaliador
    state.evaluation = { ...state.evaluation, status: "completed", finalGrade: 7 };
  });

  describe("descartar", () => {
    it("avaliação enviada ⇒ grava quem/quando/motivo e devolve ao organizador o motivo", async () => {
      const out = await discardEvaluationService("eval-1", "uid-org", { reason: "  nota fora do padrão  " });

      expect(state.discardCalls).toEqual([{ id: "eval-1", byId: ORGANIZER_OID, reason: "  nota fora do padrão  " }]);
      expect(out).toMatchObject({ discarded: true, discardReason: "nota fora do padrão", discardedById: ORGANIZER_OID });
    });

    it("sem motivo é válido (motivo opcional)", async () => {
      await expect(discardEvaluationService("eval-1", "uid-org")).resolves.toMatchObject({ discarded: true, discardReason: null });
    });

    it.each([
      ["in_progress", false],
      ["completed", false], // evento já ENCERRADO: o descarte é a correção sobre o resultado
    ])("evento %s (arquivado=%s) aceita descartar", async (status, isArchived) => {
      state.managedEvent = { id: "event-1", status, isArchived };
      await expect(discardEvaluationService("eval-1", "uid-org")).resolves.toBeDefined();
    });

    it.each([
      ["cancelled", false, "EVENT_ALREADY_FINISHED"],
      ["upcoming", false, "EVENT_NOT_IN_PROGRESS"],
      ["draft", false, "EVENT_NOT_IN_PROGRESS"],
      ["in_progress", true, "EVENT_ARCHIVED"],
      ["completed", true, "EVENT_ARCHIVED"],
    ])("evento %s (arquivado=%s) ⇒ 409 %s", async (status, isArchived, code) => {
      state.managedEvent = { id: "event-1", status, isArchived };

      await expect(discardEvaluationService("eval-1", "uid-org")).rejects.toMatchObject({ statusCode: 409, code });
      expect(state.managementCalls).toEqual([]);
    });

    it.each(["scheduled", "available", "in_progress", "no_show", "not_evaluated"])(
      "avaliação %s (não enviada) ⇒ 409 EVALUATION_NOT_DISCARDABLE",
      async (status) => {
        state.evaluation = { ...state.evaluation, status };

        await expect(discardEvaluationService("eval-1", "uid-org")).rejects.toMatchObject({ statusCode: 409, code: "EVALUATION_NOT_DISCARDABLE" });
        expect(state.managementCalls).toEqual([]);
      },
    );

    it("já descartada ⇒ 409 EVALUATION_ALREADY_DISCARDED", async () => {
      state.evaluation = { ...state.evaluation, discarded: true };

      await expect(discardEvaluationService("eval-1", "uid-org")).rejects.toMatchObject({ code: "EVALUATION_ALREADY_DISCARDED" });
    });

    it("o motivo NUNCA vai ao avaliador: a room pessoal recebe `discarded` sem motivo/autor, a room do evento só o resumo", async () => {
      await discardEvaluationService("eval-1", "uid-org", { reason: "segredo do organizador" });
      await new Promise((resolve) => setImmediate(resolve)); // notifyEvaluationChange é assíncrono

      expect(state.userEmits).toHaveLength(1);
      expect(state.userEmits[0].data).toMatchObject({ discarded: true });
      expect(state.userEmits[0].data).not.toHaveProperty("discardReason");
      expect(state.userEmits[0].data).not.toHaveProperty("discardedById");
      expect(JSON.stringify(state.userEmits[0].data)).not.toContain("segredo do organizador");

      expect(state.roomEmits).toHaveLength(1);
      expect(state.roomEmits[0].subType).toBe("evaluation_discarded");
      expect(state.roomEmits[0].data).toMatchObject({ discarded: true });
      expect(JSON.stringify(state.roomEmits[0].data)).not.toContain("segredo do organizador");
    });
  });

  describe("restaurar", () => {
    it("descartada ⇒ volta à consolidação e limpa os campos do descarte", async () => {
      state.evaluation = { ...state.evaluation, discarded: true };

      const out = await restoreDiscardedEvaluationService("eval-1", "uid-org");

      expect(state.managementCalls).toEqual(["restore"]);
      expect(out).toMatchObject({ discarded: false, discardReason: null });
    });

    it("não descartada ⇒ 409 EVALUATION_NOT_DISCARDED", async () => {
      await expect(restoreDiscardedEvaluationService("eval-1", "uid-org")).rejects.toMatchObject({ statusCode: 409, code: "EVALUATION_NOT_DISCARDED" });
      expect(state.managementCalls).toEqual([]);
    });

    it("evento encerrado aceita restaurar; cancelado não", async () => {
      state.evaluation = { ...state.evaluation, discarded: true };
      state.managedEvent = { id: "event-1", status: "completed", isArchived: false };
      await expect(restoreDiscardedEvaluationService("eval-1", "uid-org")).resolves.toBeDefined();

      state.managedEvent = { id: "event-1", status: "cancelled", isArchived: false };
      await expect(restoreDiscardedEvaluationService("eval-1", "uid-org")).rejects.toMatchObject({ code: "EVENT_ALREADY_FINISHED" });
    });
  });

  describe("leitura individual", () => {
    const discarded = () => ({ ...state.evaluation, id: "eval-1", discarded: true, discardReason: "motivo interno", discardedById: ORGANIZER_OID });

    it("o próprio avaliador vê `discarded`, mas não o motivo nem quem descartou", async () => {
      state.requesterOid = EVALUATOR_ID;
      state.evaluation = discarded();

      const out = await getEvaluationByIdService("eval-1", "uid-avaliador");

      expect(out.discarded).toBe(true);
      expect(out).not.toHaveProperty("discardReason");
      expect(out).not.toHaveProperty("discardedById");
    });

    it("a listagem 'minhas' também remove o motivo e o autor do descarte", async () => {
      state.requesterOid = EVALUATOR_ID;
      state.evaluation = discarded();

      const { items } = await listMyEvaluationsService({ requesterUid: "uid-avaliador", page: 1, limit: 20 });

      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ discarded: true, projectName: "Projeto", evaluatorName: "Avaliador" });
      expect(items[0]).not.toHaveProperty("discardReason");
      expect(items[0]).not.toHaveProperty("discardedById");
    });

    it("a listagem traz nomes/extras para a UI e NUNCA as respostas (só o progresso)", async () => {
      state.requesterOid = EVALUATOR_ID;
      state.evaluation = { ...discarded(), answers: [{ questionId: "q1", sectionId: "s1", questionType: "text", answer: SECRET }, { questionId: "q2", sectionId: "s1", questionType: "text", answer: "" }] };

      const { items } = await listMyEvaluationsService({ requesterUid: "uid-avaliador", page: 1, limit: 20 });

      expect(items[0]).toMatchObject({ eventName: "Feira de Ciências", eventEndAt: "2026-10-10T18:00:00.000Z", answeredCount: 1 });
      expect(items[0]).toHaveProperty("questionsTotal");
      expect(items[0]).not.toHaveProperty("answers");
      expect(JSON.stringify(items)).not.toContain(SECRET);
    });

    describe("filtro por status derivado (scheduled/available/overdue)", () => {
      const FA_ENDED = "fa-ended";
      const FA_FUTURE = "fa-future";
      const arrange = () => {
        state.restrictions = [
          { _id: FA_ENDED, restrictedToSessionPeriod: true },
          { _id: FA_FUTURE, restrictedToSessionPeriod: true },
        ];
        state.sessionAssignments = [
          { formAssignmentId: FA_ENDED, eventSessionId: "s-ended" },
          { formAssignmentId: FA_FUTURE, eventSessionId: "s-future" },
        ];
        state.sessions = [
          { _id: "s-ended", startsAt: new Date(Date.now() - 120 * 60_000), endsAt: new Date(Date.now() - 30 * 60_000) },
          { _id: "s-future", startsAt: new Date(Date.now() + 30 * 60_000), endsAt: new Date(Date.now() + 90 * 60_000) },
        ];
        state.notStarted = [
          { _id: "late-1", formAssignmentId: FA_ENDED, status: "available" },
          { _id: "late-2", formAssignmentId: FA_ENDED, status: "scheduled" },
          { _id: "future-1", formAssignmentId: FA_FUTURE, status: "scheduled" },
        ];
      };

      it("?statuses=overdue casa só as não iniciadas cuja sessão já terminou", async () => {
        arrange();

        await listMyEvaluationsService({ requesterUid: "uid-avaliador", statuses: ["overdue"], page: 1, limit: 20 });

        expect(state.pagedCalls[0].derivedMatch).toEqual({ statuses: [], ids: ["late-1", "late-2"] });
        expect(state.pagedCalls[0]).not.toHaveProperty("statuses");
      });

      it("scheduled e available seguem a janela (não o valor gravado) e misturam com status gravados", async () => {
        arrange();

        await listMyEvaluationsService({ requesterUid: "uid-avaliador", statuses: ["scheduled", "in_progress"], page: 1, limit: 20 });

        expect(state.pagedCalls[0].derivedMatch).toEqual({ statuses: ["in_progress"], ids: ["future-1"] });
      });

      it("só status gravados ⇒ filtro direto, sem varrer as não iniciadas", async () => {
        arrange();

        await listMyEvaluationsService({ requesterUid: "uid-avaliador", statuses: ["completed", "in_progress"], page: 1, limit: 20 });

        expect(state.pagedCalls[0]).toMatchObject({ statuses: ["completed", "in_progress"] });
        expect(state.pagedCalls[0]).not.toHaveProperty("derivedMatch");
      });

      it("status único (?status=overdue) também é resolvido", async () => {
        arrange();

        await listMyEvaluationsService({ requesterUid: "uid-avaliador", status: "overdue", page: 1, limit: 20 });

        expect(state.pagedCalls[0].derivedMatch.ids).toEqual(["late-1", "late-2"]);
      });
    });

    it("quem gerencia vê o motivo", async () => {
      state.requesterOid = ORGANIZER_OID;
      state.evaluation = discarded();

      const out = await getEvaluationByIdService("eval-1", "uid-org");

      expect(out).toMatchObject({ discarded: true, discardReason: "motivo interno", discardedById: ORGANIZER_OID });
    });
  });
});

describe("resultado consolidado do projeto fica defasado quando a média muda", () => {
  const ORGANIZER_OID = "507f1f77bcf86cd7994390ff";
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const STALE = [{ eventId: "event-1", projectId: "project-1" }];

  it("enviar a avaliação marca o resultado do projeto", async () => {
    state.form = { sections: [], settings: { evaluation: { scoringMode: "none" } } };
    await submitEvaluationService("eval-1", "uid-1", { answers });
    await flush();
    expect(state.staleCalls).toEqual(STALE);
  });

  it("descartar e restaurar marcam o resultado", async () => {
    state.requesterOid = ORGANIZER_OID;
    state.evaluation = { ...state.evaluation, status: "completed", finalGrade: 7 };
    await discardEvaluationService("eval-1", "uid-org");
    await flush();
    expect(state.staleCalls).toEqual(STALE);

    state.staleCalls = [];
    state.evaluation = { ...state.evaluation, status: "completed", discarded: true };
    await restoreDiscardedEvaluationService("eval-1", "uid-org");
    await flush();
    expect(state.staleCalls).toEqual(STALE);
  });

  it("reabrir uma avaliação enviada marca o resultado (a nota some da média)", async () => {
    state.requesterOid = ORGANIZER_OID;
    state.evaluation = { ...state.evaluation, status: "completed", finalGrade: 9 };
    await unlockEvaluationService("eval-1", "uid-org");
    await flush();
    expect(state.staleCalls).toEqual(STALE);
  });

  it("autosave, bloqueio, desbloqueio simples e ausência NÃO mexem na média ⇒ não marcam", async () => {
    await updateEvaluationAnswersService("eval-1", "uid-1", { answers });
    await flush();

    state.requesterOid = ORGANIZER_OID;
    await lockEvaluationService("eval-1", "uid-org");
    state.evaluation = { ...state.evaluation, status: "in_progress", lockedAt: new Date() };
    await unlockEvaluationService("eval-1", "uid-org");
    state.evaluation = { ...state.evaluation, status: "in_progress", lockedAt: null };
    await markNoShowService("eval-1", "uid-org");
    await flush();

    expect(state.staleCalls).toEqual([]);
  });
});

describe("socket do autosave", () => {
  it("cada salvamento pede o progresso agregado do evento (o painel recalcula, coalescido à parte)", async () => {
    await updateEvaluationAnswersService("eval-1", "uid-1", { answers });
    expect(state.progressCalls).toEqual(["event-1"]);
  });

  it("autosave recusado pela guarda NÃO dispara progresso", async () => {
    state.event = { status: "completed", isArchived: false, isDeleted: false };
    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).rejects.toBeDefined();
    expect(state.progressCalls).toEqual([]);
  });

  it("a room do evento recebe só o resumo; o avaliador recebe o payload completo na room pessoal", async () => {
    await updateEvaluationAnswersService("eval-1", "uid-1", { answers, generalFeedback: SECRET });

    expect(state.roomEmits).toHaveLength(1);
    expect(state.roomEmits[0]).toMatchObject({ eventId: "event-1", subType: "evaluation_answers_saved" });
    expect(state.roomEmits[0].data).toMatchObject({ evaluationId: "eval-1", status: "in_progress", answeredCount: 1 });
    expect(JSON.stringify(state.roomEmits[0].data)).not.toContain(SECRET);

    expect(state.userEmits).toHaveLength(1);
    expect(state.userEmits[0]).toMatchObject({ room: `notifications_${EVALUATOR_ID}`, event: "evaluation:updated" });
    expect(JSON.stringify(state.userEmits[0].data)).toContain(SECRET);
  });
});

describe("vínculo editado com o projeto publicado (syncEvaluationsAfterAssignmentEdit)", () => {
  const EVENT_ID = "507f1f77bcf86cd799439022";
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const base = (overrides: Partial<Parameters<typeof syncEvaluationsAfterAssignmentEdit>[0]> = {}) => ({
    event: { id: EVENT_ID, name: "Feira de Ciências", status: "in_progress", timezone: "UTC" },
    projectId: "project-1",
    assignmentId: "fa-1",
    hasAddedEvaluators: false,
    removedEvaluatorIds: [] as string[],
    rescheduled: [] as { evaluatorId: string; scheduledAt: Date | null }[],
    ...overrides,
  });
  const openDoc = (evaluatorId: string) => ({
    _id: `eval-${evaluatorId}`,
    contextType: "event",
    eventId: EVENT_ID,
    projectId: "project-1",
    formId: "form-1",
    formAssignmentId: "fa-1",
    evaluatorId,
    status: "available",
    answers: [],
  });

  it("horário novo: atualiza as avaliações abertas, manda ao próprio avaliador e avisa com o horário formatado", async () => {
    state.syncUpdatedDocs = [openDoc("u-1")];

    await syncEvaluationsAfterAssignmentEdit(base({ rescheduled: [{ evaluatorId: "u-1", scheduledAt: new Date("2026-10-10T15:30:00.000Z") }] }));
    await flush();

    expect(state.syncScheduleUpdates).toEqual([{ assignmentId: "fa-1", evaluatorId: "u-1", scheduledAt: new Date("2026-10-10T15:30:00.000Z") }]);
    expect(state.userEmits.filter((e) => e.event === "evaluation:updated")).toHaveLength(1);
    expect(state.dispatched).toHaveLength(1);
    expect(state.dispatched[0]).toMatchObject({
      userId: "u-1",
      trigger: "evaluation_schedule_changed",
      message: 'O horário da sua avaliação de **Projeto** em **Feira de Ciências** agora é 10/10 às 15:30.',
    });
    expect(state.progressCalls).toContain(EVENT_ID);
  });

  it("horário removido ⇒ aviso diz que o horário foi removido", async () => {
    state.syncUpdatedDocs = [openDoc("u-1")];

    await syncEvaluationsAfterAssignmentEdit(base({ rescheduled: [{ evaluatorId: "u-1", scheduledAt: null }] }));
    await flush();

    expect(state.dispatched[0].message).toContain("foi removido");
  });

  it("avaliador sem avaliação aberta (já concluiu) não é avisado de mudança de horário", async () => {
    state.syncUpdatedDocs = []; // nenhuma avaliação não-terminal

    await syncEvaluationsAfterAssignmentEdit(base({ rescheduled: [{ evaluatorId: "u-1", scheduledAt: new Date("2026-10-10T15:30:00.000Z") }] }));
    await flush();

    expect(state.dispatched).toHaveLength(0);
    expect(state.userEmits).toHaveLength(0);
  });

  it("avaliador removido: apaga as pendentes dele e o avisa da designação removida", async () => {
    await syncEvaluationsAfterAssignmentEdit(base({ removedEvaluatorIds: ["u-2"] }));
    await flush();

    expect(state.syncDeleted).toEqual([{ assignmentId: "fa-1", evaluatorIds: ["u-2"] }]);
    expect(state.dispatched).toHaveLength(1);
    expect(state.dispatched[0]).toMatchObject({ userId: "u-2", trigger: "evaluation_unassigned" });
  });

  it("avaliador adicionado: cria a avaliação dele (e o #14 avisa)", async () => {
    state.assignments = [{ _id: "fa-1", formId: "form-1", projectId: "project-1", restrictedToSessionPeriod: false, gradedEvaluators: [{ userId: "u-3" }] }];
    state.event = { name: "Feira de Ciências", status: "in_progress", isArchived: false, isDeleted: false, memberIds: ["u-3"], organizerIds: [] };

    await syncEvaluationsAfterAssignmentEdit(base({ hasAddedEvaluators: true }));
    await flush();

    expect(state.created).toHaveLength(1);
    expect(state.dispatched.map((d) => d.trigger)).toEqual(["evaluation_assigned"]);
  });

  it("evento ainda não iniciado: só limpa pendentes — não cria, não atualiza e não avisa ninguém", async () => {
    state.syncUpdatedDocs = [openDoc("u-1")];

    await syncEvaluationsAfterAssignmentEdit(
      base({
        event: { id: EVENT_ID, name: "Feira de Ciências", status: "upcoming" },
        hasAddedEvaluators: true,
        removedEvaluatorIds: ["u-2"],
        rescheduled: [{ evaluatorId: "u-1", scheduledAt: new Date("2026-10-10T15:30:00.000Z") }],
      }),
    );
    await flush();

    expect(state.syncDeleted).toHaveLength(1);
    expect(state.syncScheduleUpdates).toHaveLength(0);
    expect(state.created).toHaveLength(0);
    expect(state.dispatched).toHaveLength(0);
  });

  it("falha no meio é engolida (a edição do vínculo já foi gravada)", async () => {
    const { EvaluationsRepository } = await import("../repositories/evaluations.repository");
    vi.mocked(EvaluationsRepository.deleteNonStartedByFormAssignmentAndEvaluators).mockRejectedValueOnce(new Error("mongo caiu"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(syncEvaluationsAfterAssignmentEdit(base({ removedEvaluatorIds: ["u-2"] }))).resolves.toBeUndefined();

    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("não compareceu pelo próprio avaliador", () => {
  const asEvaluatorOnly = () => vi.mocked(checkEventPermission).mockReturnValue(false);
  afterEach(() => vi.mocked(checkEventPermission).mockReturnValue(true));

  it("avaliador (sem gestão) marca a própria avaliação aberta e fica registrado quem marcou", async () => {
    asEvaluatorOnly();
    await markNoShowService("eval-1", "uid-1");
    expect(state.managementCalls).toEqual(["no-show"]);
    expect(String(vi.mocked(EvaluationsRepository.setEvaluationNoShow).mock.calls.at(-1)?.[1])).toBe(EVALUATOR_ID);
  });

  it("avaliação bloqueada pela gestão: o avaliador não marca", async () => {
    asEvaluatorOnly();
    state.evaluation = { ...state.evaluation, lockedAt: new Date(), lockReason: "manual" };
    await expect(markNoShowService("eval-1", "uid-1")).rejects.toMatchObject({ statusCode: 409 });
    expect(state.managementCalls).toEqual([]);
  });

  it("avaliação de OUTRO avaliador, sem gestão: 403", async () => {
    asEvaluatorOnly();
    state.requesterOid = "aaaaaaaaaaaaaaaaaaaaaaaa";
    await expect(markNoShowService("eval-1", "uid-2")).rejects.toMatchObject({ statusCode: 403 });
    expect(state.managementCalls).toEqual([]);
  });

  it("desfazer: quem marcou volta a avaliação para disponível", async () => {
    state.evaluation = { ...state.evaluation, status: "no_show", noShowById: EVALUATOR_ID, noShowAt: new Date() };
    state.managedEvent = { ...state.managedEvent, memberIds: [EVALUATOR_ID], organizerIds: [] };
    await undoNoShowService("eval-1", "uid-1");
    expect(state.unlockArgs).toEqual(["available"]);
  });

  it("desfazer o que a gestão marcou: 403 e nada muda", async () => {
    state.evaluation = { ...state.evaluation, status: "no_show", noShowById: "bbbbbbbbbbbbbbbbbbbbbbbb", noShowAt: new Date() };
    state.managedEvent = { ...state.managedEvent, memberIds: [EVALUATOR_ID], organizerIds: [] };
    await expect(undoNoShowService("eval-1", "uid-1")).rejects.toMatchObject({ statusCode: 403, code: "NO_SHOW_UNDO_FORBIDDEN" });
    expect(state.unlockArgs).toEqual([]);
  });
});
