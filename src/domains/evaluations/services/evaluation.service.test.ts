import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Autosave/submit com o Mongo e o Socket.IO SUBSTITUÍDOS. Prova duas regras da Fase 3a:
 *  - a guarda mínima de evento (encerrado/cancelado/arquivado → 409; upcoming/in_progress seguem editáveis);
 *  - o socket do autosave: a room do evento nunca recebe respostas, só o avaliador recebe o payload completo.
 */

const SECRET = "RESPOSTA-SECRETA";
const EVALUATOR_ID = "507f1f77bcf86cd799439011";

const state = vi.hoisted(() => ({
  evaluation: null as Record<string, any> | null,
  event: null as Record<string, any> | null,
  eventLookups: 0,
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

vi.mock("../repositories/evaluations.repository", () => ({
  EvaluationsRepository: {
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

import { submitEvaluationService, updateEvaluationAnswersService } from "./evaluation.service";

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

  it.each(["upcoming", "in_progress"])("evento %s continua aceitando autosave", async (status) => {
    state.event = { status, isArchived: false, isDeleted: false };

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
