import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Persistência das transições (Fase 4a-2/4a-3) com o Mongo SUBSTITUÍDO: o que o envio e a reabertura gravam.
 * É aqui que se prova que reabrir LIMPA a nota (o service só decide o `reopenTo`).
 */

const mocks = vi.hoisted(() => ({ findByIdAndUpdate: vi.fn() }));

vi.mock("../models/evaluation.model", () => ({ EvaluationModel: { findByIdAndUpdate: mocks.findByIdAndUpdate } }));

import { submitEvaluation, unlockEvaluation } from "./evaluations.repository";

const lastUpdate = () => mocks.findByIdAndUpdate.mock.calls.at(-1)![1].$set;

describe("unlockEvaluation", () => {
  beforeEach(() => vi.clearAllMocks());

  it("sem reopenTo: só remove o bloqueio — status e nota ficam intactos", async () => {
    await unlockEvaluation("eval-1");

    expect(lastUpdate()).toEqual({ lockedAt: null, lockedById: null });
  });

  it("com reopenTo: muda o status E limpa finalGrade/finalPercentage/gradeSource", async () => {
    await unlockEvaluation("eval-1", "in_progress");

    expect(lastUpdate()).toEqual({
      lockedAt: null,
      lockedById: null,
      status: "in_progress",
      finalGrade: null,
      finalPercentage: null,
      gradeSource: null,
    });
    expect(mocks.findByIdAndUpdate.mock.calls[0][2]).toEqual({ new: true });
  });
});

describe("submitEvaluation", () => {
  beforeEach(() => vi.clearAllMocks());

  it("grava a nota, o percentual e a origem juntos com status completed", async () => {
    await submitEvaluation("eval-1", { answers: [], finalGrade: 8.5, finalPercentage: 85, gradeSource: "manual" });

    expect(lastUpdate()).toMatchObject({ status: "completed", finalGrade: 8.5, finalPercentage: 85, gradeSource: "manual" });
  });

  it("sem nota grava null (não 0) nos três campos", async () => {
    await submitEvaluation("eval-1", { answers: [], finalGrade: null, finalPercentage: null, gradeSource: null });

    const set = lastUpdate();
    expect(set.finalGrade).toBeNull();
    expect(set.finalPercentage).toBeNull();
    expect(set.gradeSource).toBeNull();
  });
});
