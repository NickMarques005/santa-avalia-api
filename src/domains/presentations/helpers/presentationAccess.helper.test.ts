import { beforeEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  findUserByUid: vi.fn(),
}));
vi.mock("../repositories/presentation.repository", () => ({
  PresentationRepository: { findById: mocks.findById },
}));
vi.mock("@domains/users/repositories/user.repository", () => ({ findUserByUid: mocks.findUserByUid }));

import { loadPresentationForActor } from "./presentationAccess.helper";

const creator = new Types.ObjectId();
const manager = new Types.ObjectId();
const member = new Types.ObjectId();
const outsider = new Types.ObjectId();
const pid = new Types.ObjectId().toString();

const presentation = {
  _id: pid,
  isDeleted: false,
  creatorId: creator,
  participants: [
    { userId: creator, canManage: true },
    { userId: manager, canManage: true },
    { userId: member, canManage: false },
  ],
};

/** O uid do Firebase ("fb-…") nunca é igual ao _id do User — é exatamente o bug que o helper corrige. */
const asUser = (id: Types.ObjectId, role = "avaliador") => mocks.findUserByUid.mockResolvedValue({ _id: id, role });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findById.mockResolvedValue(presentation);
});

describe("loadPresentationForActor", () => {
  it("criador gerencia mesmo com uid do Firebase diferente do _id", async () => {
    asUser(creator, "gerente");
    const access = await loadPresentationForActor("fb-creator", pid, "manage");
    expect(access).toMatchObject({ isCreator: true, canManage: true, userId: String(creator) });
  });

  it("participante com canManage gerencia", async () => {
    asUser(manager, "gerente");
    await expect(loadPresentationForActor("fb-manager", pid, "manage")).resolves.toMatchObject({ canManage: true });
  });

  it("participante sem canManage só visualiza", async () => {
    asUser(member);
    await expect(loadPresentationForActor("fb-member", pid, "view")).resolves.toMatchObject({ canManage: false });
    await expect(loadPresentationForActor("fb-member", pid, "manage")).rejects.toThrow("permissão");
  });

  it("quem não participa não visualiza; administrador sim", async () => {
    asUser(outsider);
    await expect(loadPresentationForActor("fb-out", pid, "view")).rejects.toThrow("Acesso negado");
    asUser(outsider, "administrador");
    await expect(loadPresentationForActor("fb-admin", pid, "manage")).resolves.toMatchObject({ isAdmin: true });
  });

  it("apresentação excluída ou id inválido", async () => {
    asUser(creator);
    mocks.findById.mockResolvedValue({ ...presentation, isDeleted: true });
    await expect(loadPresentationForActor("fb-creator", pid, "view")).rejects.toThrow("não encontrada");
    await expect(loadPresentationForActor("fb-creator", "x", "view")).rejects.toThrow("ID inválido");
  });
});
