import { beforeEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";

const mocks = vi.hoisted(() => ({
  findTrashed: vi.fn(),
  countTrashed: vi.fn(),
  getStats: vi.fn(),
  findForPurge: vi.fn(),
  findBatchForPurge: vi.fn(),
  restore: vi.fn(),
  purge: vi.fn(),
  resolveUser: vi.fn(),
  findUsers: vi.fn(),
  recordBulk: vi.fn(),
  notify: vi.fn(),
  findById: vi.fn(),
}));

vi.mock("../repositories/formBin.repository", () => ({
  FormBinRepository: {
    findTrashed: mocks.findTrashed,
    countTrashed: mocks.countTrashed,
    getStats: mocks.getStats,
    findForPurge: mocks.findForPurge,
    findBatchForPurge: mocks.findBatchForPurge,
    restore: mocks.restore,
  },
}));
vi.mock("../repositories/form.repository", () => ({ FormRepository: { findById: mocks.findById } }));
vi.mock("./formPurge.service", () => ({ purgeForms: mocks.purge }));
vi.mock("./form.services", () => ({ fmt: (doc: unknown) => doc, notifyFormChange: mocks.notify }));
vi.mock("@utils/helpers/user/resolveUserObjectId.helper", () => ({ resolveUserObjectId: mocks.resolveUser }));
vi.mock("@domains/users/repositories/user.repository", () => ({ findUsersByIdsLean: mocks.findUsers }));
vi.mock("@domains/activities/helpers/recordBulkActivity.helper", () => ({ recordBulkActivity: mocks.recordBulk }));

import { FormBinService } from "./formBin.service";

const EVENT_ID = new Types.ObjectId().toString();
const OWNER = new Types.ObjectId();
const library = { type: "library" as const, uid: "uid-1" };
const event = { type: "event" as const, eventId: EVENT_ID, uid: "uid-1" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveUser.mockResolvedValue(OWNER);
  mocks.findUsers.mockResolvedValue(new Map());
  mocks.getStats.mockResolvedValue({ count: 0, expiringSoonCount: 0 });
  mocks.restore.mockResolvedValue({ modifiedCount: 0 });
});

describe("FormBinService — escopo", () => {
  it("biblioteca só lista forms individuais do próprio usuário na lixeira", async () => {
    mocks.findTrashed.mockResolvedValue([]);
    mocks.countTrashed.mockResolvedValue(0);
    await FormBinService.list(library, {});

    const filter = mocks.findTrashed.mock.calls[0][0];
    expect(filter).toMatchObject({ isDeleted: true, type: "single", ownerId: OWNER });
  });

  it("evento só lista forms daquele evento na lixeira", async () => {
    mocks.findTrashed.mockResolvedValue([]);
    mocks.countTrashed.mockResolvedValue(0);
    await FormBinService.list(event, {});

    const filter = mocks.findTrashed.mock.calls[0][0];
    expect(filter.isDeleted).toBe(true);
    expect(filter.type).toBe("event");
    expect(String(filter.eventId)).toBe(EVENT_ID);
  });

  it("busca filtra a lista, mas as stats são da lixeira inteira", async () => {
    mocks.findTrashed.mockResolvedValue([]);
    mocks.countTrashed.mockResolvedValue(0);
    await FormBinService.list(library, { search: "rel(atório" });

    expect(mocks.findTrashed.mock.calls[0][0].title).toBeInstanceOf(RegExp);
    expect(mocks.getStats.mock.calls[0][0].title).toBeUndefined();
  });
});

describe("FormBinService — restaurar", () => {
  it("restaura só o que está na lixeira do escopo e aponta os ids não encontrados", async () => {
    mocks.findForPurge.mockResolvedValue([{ _id: "a", title: "A" }]);
    const result = await FormBinService.restoreMany(library, ["a", "b"]);

    expect(mocks.restore).toHaveBeenCalledWith(expect.objectContaining({ isDeleted: true }), ["a"]);
    expect(result).toEqual({ restoredCount: 1, notFoundIds: ["b"] });
  });

  it("restaurar um item que não está na lixeira dá 404", async () => {
    mocks.findForPurge.mockResolvedValue([]);
    await expect(FormBinService.restoreOne(library, "x")).rejects.toThrow("não encontrado na lixeira");
  });

  it("no evento grava 1 atividade resumindo a restauração", async () => {
    mocks.findForPurge.mockResolvedValue([{ _id: "a", title: "A" }, { _id: "b", title: "B" }]);
    mocks.findById.mockResolvedValue(null);
    await FormBinService.restoreMany(event, ["a", "b"]);

    expect(mocks.recordBulk).toHaveBeenCalledTimes(1);
    expect(mocks.recordBulk.mock.calls[0][2]).toBe("form-restored");
  });

  it("na biblioteca não grava atividade de evento", async () => {
    mocks.findForPurge.mockResolvedValue([{ _id: "a", title: "A" }]);
    await FormBinService.restoreMany(library, ["a"]);
    expect(mocks.recordBulk).not.toHaveBeenCalled();
  });
});

describe("FormBinService — excluir definitivamente", () => {
  it("purga só o que foi achado na lixeira do escopo", async () => {
    mocks.findForPurge.mockResolvedValue([{ _id: "a", title: "A" }]);
    mocks.purge.mockResolvedValue(1);
    const result = await FormBinService.permanentDeleteMany(library, ["a", "b"]);

    expect(mocks.purge).toHaveBeenCalledWith([{ _id: "a", title: "A" }]);
    expect(result).toEqual({ deletedCount: 1, notFoundIds: ["b"] });
  });

  it("excluir um item fora da lixeira dá 404", async () => {
    mocks.findForPurge.mockResolvedValue([]);
    mocks.purge.mockResolvedValue(0);
    await expect(FormBinService.permanentDeleteOne(library, "x")).rejects.toThrow("não encontrado na lixeira");
  });

  it("esvaziar purga em lotes e para sem progresso", async () => {
    mocks.findBatchForPurge.mockResolvedValueOnce([{ _id: "a" }, { _id: "b" }]).mockResolvedValueOnce([{ _id: "c" }]);
    mocks.purge.mockResolvedValueOnce(2).mockResolvedValueOnce(0);
    const result = await FormBinService.emptyBin(library);

    expect(result).toEqual({ deletedCount: 2 });
    expect(mocks.findBatchForPurge).toHaveBeenCalledTimes(2);
  });
});
