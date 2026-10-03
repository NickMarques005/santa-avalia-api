import { beforeEach, describe, expect, it, vi } from "vitest";

/** Consultas de "avaliador" nos vínculos (Fase 4a-5), com o Mongo SUBSTITUÍDO: o filtro e o `$pull` exatos. */

const OID = (n: number) => n.toString(16).padStart(24, "0");

const mocks = vi.hoisted(() => ({
  distinct: vi.fn(),
  updateMany: vi.fn(),
}));

vi.mock("../models/formAssignment.model", () => ({
  FormAssignmentModel: { distinct: mocks.distinct, updateMany: mocks.updateMany },
}));
vi.mock("@domains/forms/models/form.model", () => ({ FormModel: {} }));
vi.mock("@domains/projects/models/project.model", () => ({ ProjectModel: {} }));
vi.mock("@domains/eventSessions/models/projectSessionAssignment.model", () => ({ default: {} }));

import { findFormAssignmentIdsByEvaluator, pullEvaluatorFromFormAssignments } from "./formAssignment.repository";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.distinct.mockReturnValue({ exec: async () => [OID(7), OID(8)] });
  mocks.updateMany.mockReturnValue({ exec: async () => ({ modifiedCount: 2 }) });
});

describe("findFormAssignmentIdsByEvaluator", () => {
  it("filtra pelo evento E pelo avaliador em gradedEvaluators e devolve os ids como string", async () => {
    const ids = await findFormAssignmentIdsByEvaluator(OID(1), OID(2));

    expect(ids).toEqual([OID(7), OID(8)]);
    const [field, filter] = mocks.distinct.mock.calls[0] as unknown as [string, Record<string, any>];
    expect(field).toBe("_id");
    expect(String(filter.eventId)).toBe(OID(1));
    expect(String(filter["gradedEvaluators.userId"])).toBe(OID(2));
  });
});

describe("pullEvaluatorFromFormAssignments", () => {
  it("sem ids não consulta o banco e devolve 0", async () => {
    await expect(pullEvaluatorFromFormAssignments([], OID(2))).resolves.toBe(0);
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("faz $pull só do avaliador dado, só nos vínculos dados", async () => {
    const modified = await pullEvaluatorFromFormAssignments([OID(7), OID(8)], OID(2));

    expect(modified).toBe(2);
    const [filter, update] = mocks.updateMany.mock.calls[0] as unknown as [Record<string, any>, Record<string, any>];
    expect(filter._id.$in.map(String)).toEqual([OID(7), OID(8)]);
    expect(String(update.$pull.gradedEvaluators.userId)).toBe(OID(2));
  });
});
