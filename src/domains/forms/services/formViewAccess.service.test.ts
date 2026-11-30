import { beforeEach, describe, expect, it, vi } from "vitest";

/** GET /forms/:id — quem pode LER cada tipo de form (404 para quem não pode, sem revelar que existe). */

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  resolveUserObjectId: vi.fn(),
  eventExists: vi.fn(),
  findPresentationLink: vi.fn(),
  loadPresentationForActor: vi.fn(),
}));

vi.mock("../repositories/form.repository", () => ({ FormRepository: { findById: mocks.findById } }));
vi.mock("@utils/helpers/user/resolveUserObjectId.helper", () => ({ resolveUserObjectId: mocks.resolveUserObjectId }));
vi.mock("@domains/formAssignments/repositories/formAssignment.repository", () => ({
  FormAssignmentRepository: { findProjectsByFormIds: vi.fn(async () => new Map()) },
}));
vi.mock("@domains/events/repositories/eventMembers.repository", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@domains/events/repositories/eventMembers.repository")>()),
  isEventMember: async () => !!(await mocks.eventExists()),
}));
vi.mock("@domains/presentations/repositories/presentationProject.repository", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@domains/presentations/repositories/presentationProject.repository")>()),
  findPresentationLinkByForm: mocks.findPresentationLink,
}));
vi.mock("@domains/presentations/helpers/presentationAccess.helper", () => ({
  loadPresentationForActor: mocks.loadPresentationForActor,
}));

import { assertFormViewAccess } from "./form.service";

const form = (over: Record<string, unknown>) => ({ _id: "f1", title: "Form", sections: [], ...over });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveUserObjectId.mockResolvedValue("u1");
});

describe("assertFormViewAccess", () => {
  it("form de evento: membro lê", async () => {
    mocks.findById.mockResolvedValue(form({ type: "event", eventId: "e1" }));
    mocks.eventExists.mockResolvedValue({ _id: "e1" });
    await expect(assertFormViewAccess("f1", "uid")).resolves.toMatchObject({ type: "event" });
  });

  it("form de evento: quem não é membro recebe 404", async () => {
    mocks.findById.mockResolvedValue(form({ type: "event", eventId: "e1" }));
    mocks.eventExists.mockResolvedValue(null);
    await expect(assertFormViewAccess("f1", "uid")).rejects.toMatchObject({ statusCode: 404 });
  });

  it("cópia de apresentação: quem vê a apresentação lê", async () => {
    mocks.findById.mockResolvedValue(form({ type: "presentation" }));
    mocks.findPresentationLink.mockResolvedValue({ presentationId: "p1" });
    mocks.loadPresentationForActor.mockResolvedValue({});
    await expect(assertFormViewAccess("f1", "uid")).resolves.toMatchObject({ type: "presentation" });
    expect(mocks.loadPresentationForActor).toHaveBeenCalledWith("uid", "p1", "view");
  });

  it("cópia de apresentação: sem acesso à apresentação (ou sem vínculo) recebe 404", async () => {
    mocks.findById.mockResolvedValue(form({ type: "presentation" }));
    mocks.findPresentationLink.mockResolvedValue({ presentationId: "p1" });
    mocks.loadPresentationForActor.mockRejectedValue(new Error("Acesso negado."));
    await expect(assertFormViewAccess("f1", "uid")).rejects.toMatchObject({ statusCode: 404 });

    mocks.findPresentationLink.mockResolvedValue(null);
    await expect(assertFormViewAccess("f1", "uid")).rejects.toMatchObject({ statusCode: 404 });
  });
});
