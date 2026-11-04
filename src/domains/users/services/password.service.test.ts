import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUserByUid: vi.fn(),
  updateUser: vi.fn(),
  revokeRefreshTokens: vi.fn(),
  deleteAllSessionsByUid: vi.fn(),
  addTransactionalEmailJob: vi.fn(),
  recordUserActivity: vi.fn(),
}));
vi.mock("@resources/firebase", () => ({
  firebaseAuthService: {
    userManagement: { updateUser: mocks.updateUser },
    sessionCookies: { revokeRefreshTokens: mocks.revokeRefreshTokens },
  },
}));
vi.mock("@domains/users/repositories/user.repository", () => ({ findUserByUid: mocks.findUserByUid }));
vi.mock("@domains/sessions/repositories/session.repository", () => ({ deleteAllSessionsByUid: mocks.deleteAllSessionsByUid }));
vi.mock("@resources/queues/workers/mail/transactionalEmail/transactionalEmail.job", () => ({
  addTransactionalEmailJob: mocks.addTransactionalEmailJob,
}));
vi.mock("@domains/activities/services/userActivity.service", () => ({ recordUserActivity: mocks.recordUserActivity }));
vi.mock("@domains/activities/helpers/buildActivityActor.helper", () => ({ buildActivityActor: () => ({}) }));
vi.mock("@utils/handlers/response/errors/firebaseErrorHandler", () => ({
  handleFirebaseError: (e: unknown) => { throw e; },
}));

import { passwordService } from "./password.service";
import { UpdatePasswordSchema } from "../dtos/request/password.dto";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findUserByUid.mockResolvedValue({ _id: "id1", uid: "u1", name: "Ana", email: "ana@x.com" });
  mocks.addTransactionalEmailJob.mockResolvedValue(undefined);
  mocks.updateUser.mockResolvedValue(undefined);
});

describe("updatePassword", () => {
  it("troca a senha, derruba todas as sessões e avisa por e-mail", async () => {
    await passwordService.updatePassword("u1", "nova-senha-123");
    expect(mocks.updateUser).toHaveBeenCalledWith("u1", undefined, "nova-senha-123");
    expect(mocks.revokeRefreshTokens).toHaveBeenCalledWith("u1");
    expect(mocks.deleteAllSessionsByUid).toHaveBeenCalledWith("u1");
    expect(mocks.addTransactionalEmailJob).toHaveBeenCalledWith({
      type: "password-updated",
      payload: { name: "Ana", email: "ana@x.com" },
    });
  });

  it("falha do Firebase na troca: não encerra sessões nem envia e-mail", async () => {
    mocks.updateUser.mockRejectedValue(new Error("boom"));
    await expect(passwordService.updatePassword("u1", "nova-senha-123")).rejects.toThrow("boom");
    expect(mocks.deleteAllSessionsByUid).not.toHaveBeenCalled();
    expect(mocks.addTransactionalEmailJob).not.toHaveBeenCalled();
  });

  it("falha ao enfileirar o e-mail não derruba a troca", async () => {
    mocks.addTransactionalEmailJob.mockRejectedValue(new Error("redis"));
    await expect(passwordService.updatePassword("u1", "nova-senha-123")).resolves.toBeUndefined();
  });
});

describe("UpdatePasswordSchema", () => {
  it("exige string com 8+ caracteres", () => {
    expect(UpdatePasswordSchema.safeParse({}).success).toBe(false);
    expect(UpdatePasswordSchema.safeParse({ newPassword: "1234567" }).success).toBe(false);
    expect(UpdatePasswordSchema.safeParse({ newPassword: { $ne: "" } }).success).toBe(false);
    expect(UpdatePasswordSchema.safeParse({ newPassword: "12345678" }).success).toBe(true);
  });
});
