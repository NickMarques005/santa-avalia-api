import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findUserByUsernameLean: vi.fn(), resolveProfileAccess: vi.fn() }));
vi.mock("@domains/users/repositories/user.repository", () => ({
  findUserByUid: vi.fn(),
  findUserByUsernameLean: mocks.findUserByUsernameLean,
  updateUserByUidLean: vi.fn(),
}));
vi.mock("../helpers/profileAccess.helper", () => ({ resolveProfileAccess: mocks.resolveProfileAccess }));
vi.mock("@resources/storage/services/objectStorage.service", () => ({ objectStorageService: {} }));
vi.mock("@domains/activities/services/userActivity.service", () => ({ recordUserActivity: vi.fn() }));

import { profileService } from "./profile.service";

const user = {
  id: "id1", uid: "u1", name: "Ana", username: "ana", avatar: "http://a/x.png", role: "avaliador",
  createdAt: new Date("2026-01-01"), isProfilePrivate: true, isDeleted: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findUserByUsernameLean.mockResolvedValue(user);
});

describe("getPublicProfile", () => {
  it("restrito: só nome, username, avatar e flags — sem id/papel/data", async () => {
    mocks.resolveProfileAccess.mockResolvedValue({ level: "restricted", isOwner: false });
    const profile = await profileService.getPublicProfile("ana", "viewer");
    expect(profile).toEqual({ name: "Ana", username: "ana", avatar: "http://a/x.png", isPrivate: true, isOwner: false });
  });

  it("completo + logado: inclui id, papel e data", async () => {
    mocks.resolveProfileAccess.mockResolvedValue({ level: "full", isOwner: true });
    const profile = await profileService.getPublicProfile("ana", "u1");
    expect(profile).toMatchObject({ id: "id1", role: "avaliador", isOwner: true, isPrivate: true });
    expect(profile.createdAt).toEqual(user.createdAt);
  });

  it("completo + anônimo: sem id", async () => {
    mocks.findUserByUsernameLean.mockResolvedValue({ ...user, isProfilePrivate: false });
    mocks.resolveProfileAccess.mockResolvedValue({ level: "full", isOwner: false });
    const profile = await profileService.getPublicProfile("ana", undefined);
    expect(profile.id).toBeUndefined();
    expect(profile.isPrivate).toBe(false);
  });

  it("usuário apagado ou inexistente: 404", async () => {
    mocks.findUserByUsernameLean.mockResolvedValue({ ...user, isDeleted: true });
    await expect(profileService.getPublicProfile("ana")).rejects.toThrow("Perfil não encontrado");
    mocks.findUserByUsernameLean.mockResolvedValue(null);
    await expect(profileService.getPublicProfile("x")).rejects.toThrow("Perfil não encontrado");
  });
});

describe("getPublicProfile — about", () => {
  it("completo: devolve o Sobre com string vazia nos campos não preenchidos", async () => {
    mocks.resolveProfileAccess.mockResolvedValue({ level: "full", isOwner: false });
    mocks.findUserByUsernameLean.mockResolvedValue({ ...user, isProfilePrivate: false, about: { bio: "Oi", lattesUrl: "https://lattes.cnpq.br/1" } });
    const profile = await profileService.getPublicProfile("ana", "viewer");
    expect(profile.about).toEqual({
      bio: "Oi", institution: "", position: "", lattesUrl: "https://lattes.cnpq.br/1", linkedinUrl: "", websiteUrl: "",
    });
  });

  it("restrito: nada do Sobre vaza", async () => {
    mocks.resolveProfileAccess.mockResolvedValue({ level: "restricted", isOwner: false });
    mocks.findUserByUsernameLean.mockResolvedValue({ ...user, about: { bio: "segredo" } });
    const profile = await profileService.getPublicProfile("ana", "viewer");
    expect(profile).not.toHaveProperty("about");
  });
});
