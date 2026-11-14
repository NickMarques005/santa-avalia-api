import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Persistência das transições (Fase 4a-2/4a-3) com o Mongo SUBSTITUÍDO: o que o envio e a reabertura gravam.
 * É aqui que se prova que reabrir LIMPA a nota (o service só decide o `reopenTo`).
 */

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  countDocuments: vi.fn(() => ({ exec: async () => 0 })),
  findByIdAndUpdate: vi.fn(),
  deleteMany: vi.fn(() => ({ exec: async () => ({ deletedCount: 3 }) })),
  updateMany: vi.fn(() => ({ exec: async () => ({ modifiedCount: 2 }) })),
}));

vi.mock("../models/evaluation.model", () => ({
  EvaluationModel: {
    find: mocks.find,
    countDocuments: mocks.countDocuments,
    findByIdAndUpdate: mocks.findByIdAndUpdate,
    deleteMany: mocks.deleteMany,
    updateMany: mocks.updateMany,
  },
}));

import {
  closeInProgressEvaluationsByEvaluatorForEvent,
  deletePendingEvaluationsByEvaluatorForEvent,
  discardEvaluation,
  findEvaluationStatusesByFormAssignment,
  findEvaluationsPaged,
  restoreDiscardedEvaluation,
  submitEvaluation,
  unlockEvaluation,
} from "./evaluations.repository";

const OID = (n: number) => n.toString(16).padStart(24, "0");

const lastUpdate = () => mocks.findByIdAndUpdate.mock.calls.at(-1)![1].$set;

describe("unlockEvaluation", () => {
  beforeEach(() => vi.clearAllMocks());

  it("sem reopenTo: só remove o bloqueio — status e nota ficam intactos", async () => {
    await unlockEvaluation("eval-1");

    expect(lastUpdate()).toEqual({ lockedAt: null, lockedById: null, lockReason: null });
  });

  it("com reopenTo: muda o status E limpa finalGrade/finalPercentage/gradeSource e o \"não compareceu\"; registra a reabertura e o motivo", async () => {
    await unlockEvaluation("eval-1", "in_progress", "  faltou a 3ª pergunta  ");

    expect(lastUpdate()).toEqual({
      lockedAt: null,
      lockedById: null,
      lockReason: null,
      status: "in_progress",
      submittedAt: null,
      finalGrade: null,
      finalPercentage: null,
      gradeSource: null,
      noShowById: null,
      noShowAt: null,
      reopenedAt: expect.any(Date),
      reopenReason: "faltou a 3ª pergunta",
    });
    expect(mocks.findByIdAndUpdate.mock.calls[0][2]).toEqual({ new: true });
  });

  it("no_show → available não registra reabertura (não havia envio)", async () => {
    await unlockEvaluation("eval-1", "available");

    expect(lastUpdate()).not.toHaveProperty("reopenedAt");
  });
});

describe("discardEvaluation / restoreDiscardedEvaluation", () => {
  beforeEach(() => vi.clearAllMocks());

  it("descartar marca discarded e registra quando, quem e o motivo (aparado)", async () => {
    await discardEvaluation("eval-1", "org-oid" as any, "  fora do padrão  ");

    expect(lastUpdate()).toMatchObject({ discarded: true, discardedById: "org-oid", discardReason: "fora do padrão" });
    expect(lastUpdate().discardedAt).toBeInstanceOf(Date);
  });

  it("motivo ausente ou em branco vira null (não string vazia)", async () => {
    await discardEvaluation("eval-1", null);
    expect(lastUpdate().discardReason).toBeNull();
    await discardEvaluation("eval-1", null, "   ");
    expect(lastUpdate().discardReason).toBeNull();
  });

  it("restaurar volta discarded=false e LIMPA quando/quem/motivo", async () => {
    await restoreDiscardedEvaluation("eval-1");

    expect(lastUpdate()).toEqual({ discarded: false, discardedAt: null, discardedById: null, discardReason: null });
  });
});

describe("findEvaluationsPaged — filtro de status", () => {
  const queryOf = async (opts: Record<string, unknown>) => {
    mocks.find.mockReturnValue({ sort: () => ({ skip: () => ({ limit: () => ({ lean: () => ({ exec: async () => [] }) }) }) }) });
    await findEvaluationsPaged({ page: 1, limit: 20, ...opts } as any);
    return mocks.find.mock.calls.at(-1)![0] as Record<string, any>;
  };

  beforeEach(() => vi.clearAllMocks());

  it("`statuses` vira $in (ex.: ativas = available + in_progress)", async () => {
    expect((await queryOf({ statuses: ["available", "in_progress"] })).status).toEqual({ $in: ["available", "in_progress"] });
  });

  it("`status` único continua igualdade; sem nenhum, não filtra por status", async () => {
    expect((await queryOf({ status: "completed" })).status).toBe("completed");
    expect(await queryOf({})).not.toHaveProperty("status");
  });

  it("`statuses` vence `status` quando as duas vierem; lista vazia cai para `status`", async () => {
    expect((await queryOf({ status: "completed", statuses: ["available"] })).status).toEqual({ $in: ["available"] });
    expect((await queryOf({ status: "completed", statuses: [] })).status).toBe("completed");
  });
});

describe("findEvaluationStatusesByFormAssignment", () => {
  beforeEach(() => vi.clearAllMocks());

  it("filtra por vínculo e projeta SÓ avaliador/status/descarte (nunca respostas)", async () => {
    let selected = "";
    mocks.find.mockReturnValue({ select: (fields: string) => ((selected = fields), { lean: () => ({ exec: async () => [{ evaluatorId: "u1", status: "completed" }] }) }) });

    const rows = await findEvaluationStatusesByFormAssignment(OID(4));

    expect(rows).toEqual([{ evaluatorId: "u1", status: "completed" }]);
    expect(selected).toBe("evaluatorId external invite status discarded");
    const [filter] = mocks.find.mock.calls[0] as unknown as [Record<string, any>];
    expect(String(filter.formAssignmentId)).toBe(OID(4));
  });
});

describe("limpeza de quem saiu do evento", () => {
  beforeEach(() => vi.clearAllMocks());

  it("apagar pendentes filtra POR evento + avaliador + só os status pendentes (nunca concluídas nem terminais)", async () => {
    const deleted = await deletePendingEvaluationsByEvaluatorForEvent(OID(1), OID(2), ["scheduled", "available"]);

    expect(deleted).toBe(3);
    const [filter] = mocks.deleteMany.mock.calls[0] as unknown as [Record<string, any>];
    expect(String(filter.eventId)).toBe(OID(1));
    expect(String(filter.evaluatorId)).toBe(OID(2));
    expect(filter.status).toEqual({ $in: ["scheduled", "available"] });
  });

  it("fechar em andamento só toca `in_progress` do avaliador no evento e grava not_evaluated (respostas intactas)", async () => {
    const closed = await closeInProgressEvaluationsByEvaluatorForEvent(OID(1), OID(2));

    expect(closed).toBe(2);
    const [filter, update] = mocks.updateMany.mock.calls[0] as unknown as [Record<string, any>, Record<string, any>];
    expect(String(filter.eventId)).toBe(OID(1));
    expect(String(filter.evaluatorId)).toBe(OID(2));
    expect(filter.status).toBe("in_progress");
    expect(update).toEqual({ $set: { status: "not_evaluated" } });
  });
});

describe("submitEvaluation", () => {
  beforeEach(() => vi.clearAllMocks());

  it("grava a nota, o percentual e a origem juntos com status completed", async () => {
    await submitEvaluation("eval-1", { answers: [], finalGrade: 8.5, finalPercentage: 85, gradeSource: "manual" });

    expect(lastUpdate()).toMatchObject({ status: "completed", finalGrade: 8.5, finalPercentage: 85, gradeSource: "manual" });
  });

  it("carimba submittedAt com o momento do envio", async () => {
    await submitEvaluation("eval-1", { answers: [], finalGrade: null, finalPercentage: null, gradeSource: null });

    expect(lastUpdate().submittedAt).toBeInstanceOf(Date);
  });

  it("sem nota grava null (não 0) nos três campos", async () => {
    await submitEvaluation("eval-1", { answers: [], finalGrade: null, finalPercentage: null, gradeSource: null });

    const set = lastUpdate();
    expect(set.finalGrade).toBeNull();
    expect(set.finalPercentage).toBeNull();
    expect(set.gradeSource).toBeNull();
  });
});
