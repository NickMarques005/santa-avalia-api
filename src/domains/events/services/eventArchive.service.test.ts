import { beforeEach, describe, expect, it, vi } from "vitest";

const EVENT_ID = "507f1f77bcf86cd799439011";
const m = vi.hoisted(() => ({
  archiveEvent: vi.fn(),
  unarchiveEvent: vi.fn(),
  cancelJobsBestEffort: vi.fn(),
  syncEventLifecycleJobs: vi.fn(),
  notify: vi.fn(async () => undefined),
}));

vi.mock("../repositories/eventLifecycle.repository", () => ({ archiveEvent: m.archiveEvent, unarchiveEvent: m.unarchiveEvent }));
vi.mock("../../users/repositories/user.repository", () => ({ findUserByUid: vi.fn(async () => ({ _id: "oid-u1" })) }));
vi.mock("./eventLifecycle.shared", () => ({ cancelJobsBestEffort: m.cancelJobsBestEffort, notifyEventLifecycleChange: m.notify }));
vi.mock("@resources/queues/workers/system/eventScheduleLifecycle/eventScheduleLifecycle.job", () => ({ syncEventLifecycleJobs: m.syncEventLifecycleJobs }));
vi.mock("@utils/helpers/format/formatEntityId.helper", () => ({ default: (doc: any) => ({ ...doc, id: EVENT_ID }) }));

import { archiveEvent, unarchiveEvent } from "./eventArchive.service";

const doc = { name: "Feira", toObject: () => ({ name: "Feira" }) };

beforeEach(() => {
  vi.clearAllMocks();
  m.archiveEvent.mockResolvedValue(doc);
  m.unarchiveEvent.mockResolvedValue(doc);
});

describe("archiveEvent", () => {
  it("arquiva com o autor, cancela os jobs de ciclo de vida e avisa", async () => {
    await archiveEvent(EVENT_ID, "u1");
    expect(m.archiveEvent).toHaveBeenCalledWith(EVENT_ID, "oid-u1");
    expect(m.cancelJobsBestEffort).toHaveBeenCalledWith(EVENT_ID, "archiveEvent");
    expect(m.notify).toHaveBeenCalledWith(expect.anything(), "u1", "archived");
  });

  it("já arquivado ⇒ 409; id inválido ⇒ 400", async () => {
    m.archiveEvent.mockResolvedValue(null);
    await expect(archiveEvent(EVENT_ID, "u1")).rejects.toMatchObject({ statusCode: 409 });
    await expect(archiveEvent("x", "u1")).rejects.toMatchObject({ statusCode: 400 });
    expect(m.cancelJobsBestEffort).not.toHaveBeenCalled();
  });
});

describe("unarchiveEvent", () => {
  it("desarquiva e recria os jobs a partir do documento", async () => {
    await unarchiveEvent(EVENT_ID, "u1");
    expect(m.syncEventLifecycleJobs).toHaveBeenCalledWith({ name: "Feira" });
    expect(m.notify).toHaveBeenCalledWith(expect.anything(), "u1", "unarchived");
  });

  it("falha ao recriar jobs não desfaz o desarquivamento (o reconciliador cura)", async () => {
    m.syncEventLifecycleJobs.mockRejectedValue(new Error("redis fora"));
    await expect(unarchiveEvent(EVENT_ID, "u1")).resolves.toMatchObject({ id: EVENT_ID });
  });

  it("não estava arquivado ⇒ 409", async () => {
    m.unarchiveEvent.mockResolvedValue(null);
    await expect(unarchiveEvent(EVENT_ID, "u1")).rejects.toMatchObject({ statusCode: 409 });
  });
});
