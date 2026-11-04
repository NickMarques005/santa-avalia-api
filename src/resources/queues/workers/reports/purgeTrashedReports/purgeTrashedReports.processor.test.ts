import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ find: vi.fn(), purge: vi.fn() }));

// `find().select().limit().lean().exec()` — devolve cada lote em sequência.
const chain = (rows: unknown[]) => {
  const q: any = {};
  q.select = vi.fn(() => q);
  q.limit = vi.fn(() => q);
  q.lean = vi.fn(() => q);
  q.exec = vi.fn(async () => rows);
  return q;
};
vi.mock("@domains/reports/models/report.model", () => ({ ReportModel: { find: mocks.find } }));
vi.mock("@domains/reports/services/reportPurge.service", () => ({ purgeReports: mocks.purge }));

import { REPORT_TRASH_RETENTION_DAYS } from "@domains/reports/constants/reportTrash.constants";
import { purgeTrashedReportsProcessor } from "./purgeTrashedReports.processor";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("purgeTrashedReportsProcessor", () => {
  it("busca relatórios na lixeira há mais que a retenção (30 dias)", async () => {
    mocks.find.mockReturnValue(chain([]));
    const before = Date.now();
    await purgeTrashedReportsProcessor({} as never);
    const after = Date.now();

    const filter = mocks.find.mock.calls[0][0];
    const retentionMs = REPORT_TRASH_RETENTION_DAYS * 86_400_000;
    expect(REPORT_TRASH_RETENTION_DAYS).toBe(30);
    expect(filter.isDeleted).toBe(true);
    expect(filter.deletedAt.$lte.getTime()).toBeGreaterThanOrEqual(before - retentionMs);
    expect(filter.deletedAt.$lte.getTime()).toBeLessThanOrEqual(after - retentionMs);
    expect(mocks.purge).not.toHaveBeenCalled();
  });

  it("purga o lote encontrado e devolve quantos foram apagados", async () => {
    const batch = [{ _id: "a", storageKey: "k1" }, { _id: "b", storageKey: null }];
    mocks.find.mockReturnValue(chain(batch));
    mocks.purge.mockResolvedValue(2);

    await expect(purgeTrashedReportsProcessor({} as never)).resolves.toBe(2);
    expect(mocks.purge).toHaveBeenCalledWith(batch);
  });

  it("para quando a purga não apaga nada (não repete o mesmo lote para sempre)", async () => {
    const full = Array.from({ length: 200 }, (_, i) => ({ _id: String(i) }));
    mocks.find.mockReturnValue(chain(full));
    mocks.purge.mockResolvedValue(0);

    await purgeTrashedReportsProcessor({} as never);
    expect(mocks.purge).toHaveBeenCalledTimes(1);
  });
});
