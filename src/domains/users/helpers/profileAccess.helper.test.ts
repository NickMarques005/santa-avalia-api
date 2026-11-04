import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findUserByUidLean: vi.fn() }));
vi.mock("@domains/users/repositories/user.repository", () => ({ findUserByUidLean: mocks.findUserByUidLean }));

import { resolveProfileAccess } from "./profileAccess.helper";

const target = (isProfilePrivate: boolean) => ({ uid: "dono", isProfilePrivate });

beforeEach(() => vi.clearAllMocks());

describe("resolveProfileAccess", () => {
  it("perfil público: todos veem completo (anônimo, logado e dono)", async () => {
    expect(await resolveProfileAccess(undefined, target(false))).toEqual({ level: "full", isOwner: false });
    expect(await resolveProfileAccess("outro", target(false))).toEqual({ level: "full", isOwner: false });
    expect(await resolveProfileAccess("dono", target(false))).toEqual({ level: "full", isOwner: true });
    expect(mocks.findUserByUidLean).not.toHaveBeenCalled();
  });

  it("campo ausente (usuário antigo) conta como público", async () => {
    expect((await resolveProfileAccess(undefined, { uid: "dono" })).level).toBe("full");
  });

  it("perfil privado: dono vê completo sem consultar o banco", async () => {
    expect(await resolveProfileAccess("dono", target(true))).toEqual({ level: "full", isOwner: true });
    expect(mocks.findUserByUidLean).not.toHaveBeenCalled();
  });

  it("perfil privado: anônimo é restrito sem consultar o banco", async () => {
    expect(await resolveProfileAccess(undefined, target(true))).toEqual({ level: "restricted", isOwner: false });
    expect(mocks.findUserByUidLean).not.toHaveBeenCalled();
  });

  it("perfil privado: administrador vê completo", async () => {
    mocks.findUserByUidLean.mockResolvedValue({ role: "administrador" });
    expect(await resolveProfileAccess("adm", target(true))).toEqual({ level: "full", isOwner: false });
  });

  it("perfil privado: gerente/avaliador logado é restrito", async () => {
    for (const role of ["gerente", "avaliador"]) {
      mocks.findUserByUidLean.mockResolvedValue({ role });
      expect((await resolveProfileAccess("x", target(true))).level).toBe("restricted");
    }
  });

  it("perfil privado: viewer não encontrado é restrito", async () => {
    mocks.findUserByUidLean.mockResolvedValue(null);
    expect((await resolveProfileAccess("x", target(true))).level).toBe("restricted");
  });
});
