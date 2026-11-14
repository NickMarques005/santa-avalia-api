import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Pausa da revisão do form (PLANO_REVISAO_FORM_EM_ANDAMENTO) com o Mongo SUBSTITUÍDO: avaliação criada ou reaberta
 * enquanto a revisão pausa as respostas já nasce/continua na pausa — senão o avaliador responderia a versão antiga.
 */

const mocks = vi.hoisted(() => ({
  pausedForms: [] as { _id: string; revisionState: { startedById: string | null } }[],
  formFind: vi.fn(),
  insertMany: vi.fn(async (docs: unknown[]) => docs),
  create: vi.fn(async (doc: unknown) => doc),
  findOneAndUpdate: vi.fn(async () => ({ relocked: true })),
}));

vi.mock("@domains/forms/models/form.model", () => ({
  FormModel: {
    find: mocks.formFind.mockImplementation((query: { _id: { $in: string[] } }) => ({
      select: () => ({
        lean: () => ({ exec: async () => mocks.pausedForms.filter((form) => query._id.$in.includes(form._id)) }),
      }),
    })),
  },
}));

vi.mock("../models/evaluation.model", () => ({
  EvaluationModel: { insertMany: mocks.insertMany, create: mocks.create, findOneAndUpdate: mocks.findOneAndUpdate },
}));

import {
  createEvaluation,
  createManyEvaluations,
  relockIfFormRevisionPaused,
  withFormRevisionPause,
} from "./evaluations.repository";

const PAUSED = "f".repeat(24);
const FREE = "a".repeat(24);
const STARTER = "b".repeat(24);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pausedForms = [{ _id: PAUSED, revisionState: { startedById: STARTER } }];
});

describe("withFormRevisionPause", () => {
  it("só a avaliação do form pausado ganha a pausa (quem pausou + motivo form_revision)", async () => {
    const [paused, free] = await withFormRevisionPause([
      { formId: PAUSED, status: "available" },
      { formId: FREE, status: "available" },
    ]);

    expect(paused).toMatchObject({ lockedById: STARTER, lockReason: "form_revision" });
    expect(paused.lockedAt).toBeInstanceOf(Date);
    expect(free).toEqual({ formId: FREE, status: "available" });
  });

  it("não sobrescreve um bloqueio existente nem pausa status encerrado", async () => {
    const lockedAt = new Date("2026-11-01T10:00:00Z");
    const out = await withFormRevisionPause([
      { formId: PAUSED, status: "in_progress", lockedAt },
      { formId: PAUSED, status: "completed" },
    ]);

    expect(out[0].lockedAt).toBe(lockedAt);
    expect(out[1]).toEqual({ formId: PAUSED, status: "completed" });
  });

  it("sem form pausável não consulta o banco", async () => {
    await withFormRevisionPause([{ formId: PAUSED, status: "completed" }]);
    expect(mocks.formFind).not.toHaveBeenCalled();
  });
});

describe("criação respeita a pausa", () => {
  it("createManyEvaluations grava as novas do form pausado já bloqueadas", async () => {
    await createManyEvaluations([{ formId: PAUSED as never, status: "scheduled" }, { formId: FREE as never, status: "scheduled" }]);

    const [docs] = mocks.insertMany.mock.calls.at(-1)! as unknown as [Record<string, unknown>[]];
    expect(docs[0]).toMatchObject({ lockReason: "form_revision" });
    expect(docs[1].lockReason).toBeUndefined();
  });

  it("createEvaluation idem", async () => {
    await createEvaluation({ formId: PAUSED as never, status: "available" });
    expect(mocks.create.mock.calls.at(-1)![0]).toMatchObject({ lockReason: "form_revision" });
  });
});

describe("relockIfFormRevisionPaused", () => {
  it("avaliação que voltou a ficar aberta no form pausado volta para a pausa (só se ainda estiver sem bloqueio)", async () => {
    const out = await relockIfFormRevisionPaused({ _id: "eval-1", formId: PAUSED, status: "in_progress", lockedAt: null });

    expect(out).toEqual({ relocked: true });
    const [filter, update] = mocks.findOneAndUpdate.mock.calls.at(-1)! as unknown as [object, { $set: object }];
    expect(filter).toEqual({ _id: "eval-1", lockedAt: null });
    expect(update.$set).toMatchObject({ lockedById: STARTER, lockReason: "form_revision" });
  });

  it("form sem pausa ⇒ não mexe (null)", async () => {
    expect(await relockIfFormRevisionPaused({ _id: "eval-1", formId: FREE, status: "in_progress", lockedAt: null })).toBeNull();
    expect(mocks.findOneAndUpdate).not.toHaveBeenCalled();
  });
});
