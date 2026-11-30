import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findBatch: vi.fn(), purge: vi.fn() }));

vi.mock("@domains/forms/repositories/formBin.repository", () => ({
  FormBinRepository: { findBatchForPurge: mocks.findBatch },
}));
vi.mock("@domains/forms/services/formPurge.service", () => ({ purgeForms: mocks.purge }));

import { FORM_TRASH_PURGE_BATCH } from "@domains/forms/constants/formTrash.constants";
import { purgeTrashedFormsProcessor } from "./purgeTrashedForms.processor";

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ _id: `f${i}` }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("purgeTrashedFormsProcessor", () => {
  it("só busca forms na lixeira com prazo definido e vencido", async () => {
    mocks.findBatch.mockResolvedValueOnce([]);
    const before = Date.now();
    await purgeTrashedFormsProcessor({} as never);

    const [filter, limit] = mocks.findBatch.mock.calls[0];
    expect(filter.isDeleted).toBe(true);
    expect(filter.trashExpiresAt.$ne).toBeNull();
    expect(filter.trashExpiresAt.$lte.getTime()).toBeGreaterThanOrEqual(before);
    expect(limit).toBe(FORM_TRASH_PURGE_BATCH);
    expect(mocks.purge).not.toHaveBeenCalled();
  });

  it("purga em lotes até acabar", async () => {
    mocks.findBatch.mockResolvedValueOnce(rows(FORM_TRASH_PURGE_BATCH)).mockResolvedValueOnce(rows(3)).mockResolvedValueOnce([]);
    mocks.purge.mockImplementation(async (batch: unknown[]) => batch.length);

    const purged = await purgeTrashedFormsProcessor({} as never);

    expect(purged).toBe(FORM_TRASH_PURGE_BATCH + 3);
    expect(mocks.purge).toHaveBeenCalledTimes(2);
  });

  it("para quando um lote não apaga nada (não repete o mesmo lote para sempre)", async () => {
    mocks.findBatch.mockResolvedValue(rows(FORM_TRASH_PURGE_BATCH));
    mocks.purge.mockResolvedValue(0);

    const purged = await purgeTrashedFormsProcessor({} as never);

    expect(purged).toBe(0);
    expect(mocks.findBatch).toHaveBeenCalledTimes(1);
  });
});
