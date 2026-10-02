import { beforeEach, describe, expect, it, vi } from "vitest";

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
  eventLookups: 0,
  managementCalls: [] as string[],
  updateCalls: [] as unknown[],
  roomEmits: [] as { eventId: string; subType: string; data: any }[],
  userEmits: [] as { room: string; event: string; data: any }[],
  progressCalls: [] as string[],
}));

vi.mock("../models/evaluation.model", () => ({
  EvaluationModel: { findById: vi.fn(async () => state.evaluation) },
}));

vi.mock("@domains/events/models/event.model", () => ({
  AcademicEventModel: {
    findById: vi.fn(() => {
      state.eventLookups += 1;
      return { select: () => ({ lean: () => ({ exec: async () => state.event }) }) };
    }),
  },
}));

vi.mock("@utils/helpers/user/resolveUserObjectId.helper", () => ({
  resolveUserObjectId: vi.fn(async () => EVALUATOR_ID),
}));

// Gestão (lock/unlock/no-show): o evento vem de `getEventWithMembers` e a permissão é liberada — o que se testa é a guarda de estado do evento.
vi.mock("@domains/events/helpers/loadEventWithMembers.helper", () => ({ getEventWithMembers: vi.fn(async () => state.managedEvent) }));
vi.mock("@domains/events/helpers/checkEventPermission.helper", () => ({ checkEventPermission: vi.fn(() => true) }));
// Efeitos colaterais pós-ação (activity/socket) rodam sem Mongo.
vi.mock("@domains/projects/models/project.model", () => ({
  ProjectModel: { findById: vi.fn(() => ({ select: () => ({ lean: async () => ({ name: "Projeto" }) }) })) },
}));
vi.mock("@domains/forms/models/form.model", () => ({
  FormModel: { findById: vi.fn(() => ({ select: () => ({ lean: async () => ({ title: "Formulário" }) }) })) },
}));
vi.mock("@domains/users/repositories/user.repository", () => ({ findUserByUid: vi.fn(async () => null) }));
vi.mock("@domains/activities/services/eventActivity.service", () => ({ recordEventActivity: vi.fn(async () => undefined) }));

vi.mock("../repositories/evaluations.repository", () => ({
  EvaluationsRepository: {
    lockEvaluation: vi.fn(async () => {
      state.managementCalls.push("lock");
      return { ...state.evaluation, id: "eval-1", lockedAt: new Date() };
    }),
    unlockEvaluation: vi.fn(async () => {
      state.managementCalls.push("unlock");
      return { ...state.evaluation, id: "eval-1", lockedAt: null };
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
        round: 1,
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
vi.mock("@resources/socket/utils/emit", () => ({
  emitToRoom: vi.fn((_io: unknown, room: string, event: string, data: any) => {
    state.userEmits.push({ room, event, data });
  }),
}));

import {
  lockEvaluationService,
  markNoShowService,
  submitEvaluationService,
  unlockEvaluationService,
  updateEvaluationAnswersService,
} from "./evaluation.service";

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
  state.managedEvent = { id: "event-1", status: "in_progress", isArchived: false };
  state.managementCalls = [];
  state.eventLookups = 0;
  state.updateCalls = [];
  state.roomEmits = [];
  state.userEmits = [];
  state.progressCalls = [];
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

    await expect(updateEvaluationAnswersService("eval-1", "uid-1", { answers })).resolves.toBeDefined();
    expect(state.eventLookups).toBe(0);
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

describe("ações de gestão exigem evento em andamento", () => {
  const actions = [
    ["lock", (id: string, uid: string) => lockEvaluationService(id, uid)],
    ["unlock", (id: string, uid: string) => unlockEvaluationService(id, uid)],
    ["no-show", (id: string, uid: string) => markNoShowService(id, uid)],
  ] as const;

  it.each(actions)("%s com o evento em andamento passa e grava", async (name, run) => {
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
