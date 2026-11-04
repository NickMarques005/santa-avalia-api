import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUserByUid: vi.fn(),
  updateUserFields: vi.fn(),
  verify: vi.fn(),
  findUserByUidLean: vi.fn(),
}));
vi.mock("@resources/firebase/services/firebaseAuth.service", () => ({
  userManagement: { getUserByUid: mocks.getUserByUid, updateUserFields: mocks.updateUserFields },
  customToken: { verify: mocks.verify },
}));
vi.mock("@domains/users/repositories/user.repository", () => ({ findUserByUidLean: mocks.findUserByUidLean }));

import { providersService } from "./providers.service";

const record = (providers: { providerId: string; email?: string }[], email = "ana@outlook.com") => ({
  email,
  providerData: providers,
});

beforeEach(() => vi.clearAllMocks());

describe("unlinkProvider", () => {
  it("bloqueia remover o único método de login", async () => {
    mocks.getUserByUid.mockResolvedValue(record([{ providerId: "google.com" }]));
    await expect(providersService.unlinkProvider("u1", "google.com")).rejects.toThrow("único método de login");
    expect(mocks.updateUserFields).not.toHaveBeenCalled();
  });

  it("bloqueia provedor que não está vinculado", async () => {
    mocks.getUserByUid.mockResolvedValue(record([{ providerId: "google.com" }, { providerId: "password" }]));
    await expect(providersService.unlinkProvider("u1", "microsoft.com")).rejects.toThrow("não está vinculado");
  });

  it("desvincula quando há mais de um método", async () => {
    mocks.getUserByUid.mockResolvedValue(record([{ providerId: "google.com" }, { providerId: "password" }]));
    await providersService.unlinkProvider("u1", "google.com");
    expect(mocks.updateUserFields).toHaveBeenCalledWith("u1", { providersToUnlink: ["google.com"] });
  });

  it("exige sessão", async () => {
    await expect(providersService.unlinkProvider(undefined, "google.com")).rejects.toThrow("Sessão expirada");
  });
});

describe("linkProviderWithIdToken", () => {
  beforeEach(() => {
    mocks.verify.mockResolvedValue({ uid: "u1" });
    mocks.findUserByUidLean.mockResolvedValue({ email: "Ana@Outlook.com" });
  });

  it("aceita provedor com o mesmo e-mail (case-insensitive, qualquer domínio)", async () => {
    mocks.getUserByUid.mockResolvedValue(
      record([{ providerId: "password", email: "ana@outlook.com" }, { providerId: "microsoft.com", email: "ANA@outlook.com" }])
    );
    await providersService.linkProviderWithIdToken("u1", "tok", "microsoft.com");
    expect(mocks.updateUserFields).not.toHaveBeenCalled();
  });

  it("e-mail diferente: desvincula o provedor e recusa", async () => {
    mocks.getUserByUid.mockResolvedValue(
      record([{ providerId: "password", email: "ana@outlook.com" }, { providerId: "google.com", email: "outra@gmail.com" }])
    );
    await expect(providersService.linkProviderWithIdToken("u1", "tok", "google.com")).rejects.toThrow("é diferente");
    expect(mocks.updateUserFields).toHaveBeenCalledTimes(1);
    expect(mocks.updateUserFields).toHaveBeenCalledWith("u1", { providersToUnlink: ["google.com"] });
  });

  it("e-mail/senha com e-mail diferente: desvincula e restaura o e-mail da conta", async () => {
    mocks.getUserByUid.mockResolvedValue(
      record([{ providerId: "google.com", email: "ana@outlook.com" }, { providerId: "password", email: "x@x.com" }], "x@x.com")
    );
    await expect(providersService.linkProviderWithIdToken("u1", "tok", "password")).rejects.toThrow("é diferente");
    expect(mocks.updateUserFields).toHaveBeenNthCalledWith(1, "u1", { providersToUnlink: ["password"] });
    expect(mocks.updateUserFields).toHaveBeenNthCalledWith(2, "u1", { email: "Ana@Outlook.com" });
  });

  it("recusa token de outro usuário", async () => {
    mocks.verify.mockResolvedValue({ uid: "u2" });
    await expect(providersService.linkProviderWithIdToken("u1", "tok", "google.com")).rejects.toThrow("não corresponde");
  });
});
