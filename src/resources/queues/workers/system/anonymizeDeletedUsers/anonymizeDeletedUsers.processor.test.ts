import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  anonymize: vi.fn(),
  getByEmail: vi.fn(),
  deleteUser: vi.fn(),
}));
vi.mock("@resources/firebase", () => ({
  firebaseAuthService: { userManagement: { getUserByEmail: mocks.getByEmail, deleteUser: mocks.deleteUser } },
}));
vi.mock("@domains/users/repositories/user.repository", () => ({ findUsersPendingAnonymization: mocks.find }));
vi.mock("@domains/admin/repositories/adminUserBin.repository", () => ({ anonymizeBinUsersByIds: mocks.anonymize }));

import { ANONYMIZATION_RETENTION_DAYS, anonymizeDeletedUsersProcessor } from "./anonymizeDeletedUsers.processor";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  mocks.deleteUser.mockResolvedValue(undefined);
  mocks.anonymize.mockResolvedValue(undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.USER_ANONYMIZATION_DRY_RUN;
});

describe("anonymizeDeletedUsersProcessor", () => {
  it("busca contas excluídas há mais de 30 dias", async () => {
    mocks.find.mockResolvedValue([]);
    const before = Date.now();
    await anonymizeDeletedUsersProcessor();
    const after = Date.now();
    const cutoff = (mocks.find.mock.calls[0][0] as Date).getTime();
    const retentionMs = ANONYMIZATION_RETENTION_DAYS * 86_400_000;
    expect(ANONYMIZATION_RETENTION_DAYS).toBe(30);
    // o corte é calculado durante a execução, então fica entre os dois instantes medidos
    expect(cutoff).toBeGreaterThanOrEqual(before - retentionMs);
    expect(cutoff).toBeLessThanOrEqual(after - retentionMs);
  });

  it("por padrão roda em dry run e não altera nada", async () => {
    mocks.find.mockResolvedValue([{ _id: "1", uid: "", email: "a@x.com" }]);
    await expect(anonymizeDeletedUsersProcessor()).resolves.toEqual({ anonymized: 0 });
    expect(mocks.deleteUser).not.toHaveBeenCalled();
    expect(mocks.anonymize).not.toHaveBeenCalled();
  });

  it("modo real: apaga o Firebase (por e-mail quando uid está vazio) e anonimiza", async () => {
    process.env.USER_ANONYMIZATION_DRY_RUN = "false";
    mocks.find.mockResolvedValue([
      { _id: "1", uid: "", email: "a@x.com" },
      { _id: "2", uid: "u2", email: "b@x.com" },
    ]);
    mocks.getByEmail.mockResolvedValue({ uid: "fb-1" });

    await expect(anonymizeDeletedUsersProcessor()).resolves.toEqual({ anonymized: 2 });
    expect(mocks.getByEmail).toHaveBeenCalledWith("a@x.com");
    expect(mocks.deleteUser).toHaveBeenCalledWith("fb-1");
    expect(mocks.deleteUser).toHaveBeenCalledWith("u2");
    expect(mocks.anonymize).toHaveBeenCalledWith(["1"]);
    expect(mocks.anonymize).toHaveBeenCalledWith(["2"]);
  });

  it("conta Firebase já inexistente não impede a anonimização; outro erro pula a conta", async () => {
    process.env.USER_ANONYMIZATION_DRY_RUN = "false";
    mocks.find.mockResolvedValue([
      { _id: "1", uid: "u1", email: "a@x.com" },
      { _id: "2", uid: "u2", email: "b@x.com" },
    ]);
    mocks.deleteUser
      .mockRejectedValueOnce({ code: "auth/user-not-found" })
      .mockRejectedValueOnce(new Error("rede"));

    await expect(anonymizeDeletedUsersProcessor()).resolves.toEqual({ anonymized: 1 });
    expect(mocks.anonymize).toHaveBeenCalledTimes(1);
    expect(mocks.anonymize).toHaveBeenCalledWith(["1"]);
  });
});
