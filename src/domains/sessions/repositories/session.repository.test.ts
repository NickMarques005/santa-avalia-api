import { beforeEach, describe, expect, it, vi } from "vitest";

/** Filtros exatos das consultas de sessão (Mongo substituído): são eles que garantem "só sessão viva", "escopo por uid" e a proteção contra injeção NoSQL. */

const mocks = vi.hoisted(() => ({ find: vi.fn(), findOne: vi.fn(), deleteOne: vi.fn(), deleteMany: vi.fn() }));
vi.mock("../models/session.model", () => ({ UserSessionModel: mocks }));

import { deleteAllOtherSessions, deleteAllSessionsByUid, deleteUserSession, findActiveUserSessionsByUid, findLiveSession } from "./session.repository";

const lean = (rows: unknown) => ({ lean: async () => rows });
const row = { _id: { toString: () => "id1" }, sessionId: "s1", uid: "u1" };

beforeEach(() => vi.clearAllMocks());

describe("findLiveSession", () => {
  it("só consulta com string — cookie-parser pode entregar objeto (injeção NoSQL)", async () => {
    expect(await findLiveSession({ $ne: "" }, "u1")).toBeNull();
    expect(await findLiveSession(undefined, "u1")).toBeNull();
    expect(mocks.findOne).not.toHaveBeenCalled();
  });

  it("filtra por sessionId + uid + validade (expiresAt > agora)", async () => {
    mocks.findOne.mockReturnValue(lean(row));
    const before = Date.now();

    const session = await findLiveSession("s1", "u1");

    const filter = mocks.findOne.mock.calls[0][0];
    expect(filter).toMatchObject({ sessionId: "s1", uid: "u1" });
    expect(filter.expiresAt.$gt.getTime()).toBeGreaterThanOrEqual(before);
    expect(session?._id).toBe("id1");
  });

  it("sem documento → null", async () => {
    mocks.findOne.mockReturnValue(lean(null));
    expect(await findLiveSession("s1", "u1")).toBeNull();
  });
});

describe("findActiveUserSessionsByUid", () => {
  it("lista só as sessões do uid ainda dentro da validade", async () => {
    mocks.find.mockReturnValue(lean([row]));

    const sessions = await findActiveUserSessionsByUid("u1");

    const filter = mocks.find.mock.calls[0][0];
    expect(filter.uid).toBe("u1");
    expect(filter.expiresAt.$gt).toBeInstanceOf(Date);
    expect(sessions).toHaveLength(1);
  });
});

describe("encerrar sessões", () => {
  it("deleteUserSession apaga escopado por uid (não encerra sessão de outro usuário)", async () => {
    mocks.deleteOne.mockResolvedValue({ deletedCount: 1 });
    await deleteUserSession("u1", "s1");
    expect(mocks.deleteOne).toHaveBeenCalledWith({ uid: "u1", sessionId: "s1" });
  });

  it("deleteUserSession ignora sessionId que não é string", async () => {
    await deleteUserSession("u1", { $ne: "" });
    expect(mocks.deleteOne).not.toHaveBeenCalled();
  });

  it("deleteAllOtherSessions apaga as do uid exceto a atual", async () => {
    mocks.deleteMany.mockResolvedValue({ deletedCount: 2 });
    await deleteAllOtherSessions("u1", "atual");
    expect(mocks.deleteMany).toHaveBeenCalledWith({ uid: "u1", sessionId: { $ne: "atual" } });
  });
});

describe("deleteAllSessionsByUid", () => {
  it("apaga todas as sessões do uid (sem exceção)", async () => {
    await deleteAllSessionsByUid("u1");
    expect(mocks.deleteMany).toHaveBeenCalledWith({ uid: "u1" });
  });
});
