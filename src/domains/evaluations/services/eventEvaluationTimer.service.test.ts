import { beforeEach, describe, expect, it, vi } from "vitest";

/** Cronômetro da avaliação de EVENTO ("Tempo por avaliação"): quem pode e quando. */

const mocks = vi.hoisted(() => ({
  findEvaluation: vi.fn(),
  findUser: vi.fn(),
  apply: vi.fn(async () => ({ running: true, elapsedMs: 0, updatedBy: "Ana", updatedAt: null })),
  canManage: vi.fn(() => false),
}));

vi.mock("../models/evaluation.model", () => ({
  EvaluationModel: {
    findOne: () => ({ select: () => ({ lean: () => ({ exec: mocks.findEvaluation }) }) }),
    find: () => ({ lean: () => ({ exec: async () => [] }) }),
  },
}));
vi.mock("@domains/users/models/user.model", () => ({
  UserModel: { findOne: () => ({ select: () => ({ lean: () => ({ exec: mocks.findUser }) }) }) },
}));
vi.mock("@domains/events/helpers/checkEventPermission.helper", () => ({ checkEventPermission: mocks.canManage }));
vi.mock("./evaluationTimer.service", () => ({
  applyEvaluationTimerAction: mocks.apply,
  stopRunningEvaluationTimers: vi.fn(async () => []),
  TIMER_OPEN_STATUSES: ["scheduled", "available", "overdue", "in_progress"],
}));
vi.mock("./evaluation.service", () => ({ emitEvaluationUpdate: vi.fn(), fmt: (doc: unknown) => doc }));

import { controlEventEvaluationTimerService } from "./eventEvaluationTimer.service";

const EVAL_ID = "64b000000000000000000001";
const SELF = "64b0000000000000000000aa";
const event = (over: Record<string, unknown> = {}) =>
  ({ id: "64b0000000000000000000e1", status: "in_progress", settings: { evaluation: { evaluationTimerMinutes: 10 } }, ...over }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findUser.mockResolvedValue({ _id: SELF, name: "Ana" });
  mocks.findEvaluation.mockResolvedValue({ evaluatorId: SELF, status: "in_progress", lockedAt: null });
  mocks.canManage.mockReturnValue(false);
});

describe("controlEventEvaluationTimerService", () => {
  it("avaliador inicia a própria avaliação", async () => {
    await expect(controlEventEvaluationTimerService(event(), "uid", EVAL_ID, "start")).resolves.toMatchObject({ evaluationId: EVAL_ID });
    expect(mocks.apply).toHaveBeenCalledWith(expect.anything(), "start", { userId: SELF, name: "Ana" });
  });

  it("evento fora de andamento ou configuração desligada → 409", async () => {
    await expect(controlEventEvaluationTimerService(event({ status: "completed" }), "uid", EVAL_ID, "start")).rejects.toMatchObject({ statusCode: 409 });
    await expect(
      controlEventEvaluationTimerService(event({ settings: { evaluation: { evaluationTimerMinutes: null } } }), "uid", EVAL_ID, "start"),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("outra pessoa não inicia; zerar só com gestão", async () => {
    mocks.findEvaluation.mockResolvedValue({ evaluatorId: "64b0000000000000000000bb", status: "in_progress", lockedAt: null });
    await expect(controlEventEvaluationTimerService(event(), "uid", EVAL_ID, "start")).rejects.toMatchObject({ statusCode: 403 });
    await expect(controlEventEvaluationTimerService(event(), "uid", EVAL_ID, "reset")).rejects.toMatchObject({ statusCode: 403 });
    mocks.canManage.mockReturnValue(true);
    await expect(controlEventEvaluationTimerService(event(), "uid", EVAL_ID, "reset")).resolves.toBeTruthy();
  });

  it("enviada fica ENCERRADA: não retoma nem zera", async () => {
    mocks.findEvaluation.mockResolvedValue({ evaluatorId: SELF, status: "completed", lockedAt: null });
    mocks.canManage.mockReturnValue(true);
    await expect(controlEventEvaluationTimerService(event(), "uid", EVAL_ID, "start")).rejects.toMatchObject({ statusCode: 409 });
    await expect(controlEventEvaluationTimerService(event(), "uid", EVAL_ID, "reset")).rejects.toMatchObject({ statusCode: 409 });
  });

  it("bloqueada ou com a sessão ainda por começar não inicia", async () => {
    mocks.findEvaluation.mockResolvedValue({ evaluatorId: SELF, status: "in_progress", lockedAt: new Date() });
    await expect(controlEventEvaluationTimerService(event(), "uid", EVAL_ID, "start")).rejects.toMatchObject({ statusCode: 409 });
    mocks.findEvaluation.mockResolvedValue({ evaluatorId: SELF, status: "scheduled", lockedAt: null });
    await expect(controlEventEvaluationTimerService(event(), "uid", EVAL_ID, "start")).rejects.toMatchObject({ statusCode: 409 });
  });
});
