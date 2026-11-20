import { beforeEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";

const state = vi.hoisted(() => ({
  presentation: null as any,
  projects: [] as any[],
  existing: [] as any[],
  created: [] as any[],
}));

vi.mock("../repositories/presentation.repository", () => ({
  PresentationRepository: { findById: vi.fn(async () => state.presentation) },
}));
vi.mock("../repositories/presentation-project.repository", () => ({
  PresentationProjectRepository: { findAllByPresentation: vi.fn(async () => state.projects) },
}));
vi.mock("@domains/evaluations/models/evaluation.model", () => ({
  EvaluationModel: { find: vi.fn(() => ({ select: () => ({ lean: () => ({ exec: async () => state.existing }) }) })) },
}));
vi.mock("@domains/evaluations/repositories/evaluations.repository", () => ({
  EvaluationsRepository: {
    createManyEvaluations: vi.fn(async (payloads: any[]) => {
      state.created.push(...payloads);
      return payloads;
    }),
  },
}));
vi.mock("@domains/users/models/user.model", () => ({ UserModel: {} }));
vi.mock("../helpers/presentationAccess.helper", () => ({ loadPresentationForActor: vi.fn() }));

import { materializePresentationEvaluations } from "./presentationEvaluations.service";

const oid = () => new Types.ObjectId();
const PID = oid().toString();
const [ANA, BIA] = [oid(), oid()];
const [P1, P2] = [oid(), oid()];
const [F1, F2] = [oid(), oid()];

beforeEach(() => {
  state.presentation = { _id: PID, participants: [{ userId: ANA }, { userId: BIA }] };
  state.projects = [
    { _id: P1, formIds: [F1, F2] },
    { _id: P2, formIds: [F1] },
  ];
  state.existing = [];
  state.created = [];
});

describe("materializePresentationEvaluations", () => {
  it("só os designados ganham avaliação; par sem designação fica aberto (nada criado)", async () => {
    state.projects = [
      { _id: P1, formIds: [F1, F2], formEvaluators: [{ formId: F1, evaluatorIds: [ANA, BIA] }] },
      { _id: P2, formIds: [F1], formEvaluators: [{ formId: F1, evaluatorIds: [BIA] }] },
    ];
    const { createdCount } = await materializePresentationEvaluations(PID);

    expect(createdCount).toBe(3); // P1×F1: Ana e Bia; P2×F1: Bia; P1×F2 aberto
    expect(state.created.every((p) => p.contextType === "presentation" && p.status === "available" && p.eventId === null)).toBe(true);
    expect(state.created.some((p) => p.projectId === P1 && p.formId === F2)).toBe(false);
    const linkOf = (projectId: Types.ObjectId, formId: Types.ObjectId) =>
      new Set(state.created.filter((p) => p.projectId === projectId && p.formId === formId).map((p) => String(p.formAssignmentId)));
    // Mesmo par ⇒ mesmo vínculo para os dois avaliadores; pares diferentes ⇒ vínculos diferentes.
    expect(linkOf(P1, F1).size).toBe(1);
    expect(new Set([...linkOf(P1, F1), ...linkOf(P2, F1)]).size).toBe(2);
  });

  it("com escopo, cria só para o par e os avaliadores pedidos, reaproveitando o vínculo do par", async () => {
    const existingLink = oid();
    state.existing = [{ projectId: P1, formId: F2, formAssignmentId: existingLink }];
    const newcomer = oid();

    await materializePresentationEvaluations(PID, { projectId: String(P1), formId: String(F2), evaluatorIds: [String(newcomer)] });

    expect(state.created).toHaveLength(1);
    expect(String(state.created[0].evaluatorId)).toBe(String(newcomer));
    expect(state.created[0].formAssignmentId).toBe(existingLink);
  });

  it("apresentação inexistente não cria nada", async () => {
    state.presentation = null;
    await expect(materializePresentationEvaluations(PID)).resolves.toEqual({ createdCount: 0 });
    expect(state.created).toHaveLength(0);
  });
});
