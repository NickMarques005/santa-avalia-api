import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Processador de geração: idempotente (a recuperação pode reenfileirar e sobrar um job duplicado), conta tentativas
 * e lê o `persist` do documento quando o job perdeu o payload.
 */

type FakeReport = Record<string, any>;
const state = vi.hoisted(() => ({ report: null as FakeReport | null, history: [] as string[] }));

vi.mock("@domains/reports/models/report.model", () => ({
  ReportModel: { findById: vi.fn(() => ({ exec: async () => state.report })) },
}));
vi.mock("@domains/reports/services/reportAggregation.service", () => ({ aggregateReportData: vi.fn(async () => ({ rows: [] })) }));
vi.mock("@domains/reports/services/reportFileRenderer.service", () => ({ renderReportFile: vi.fn(async () => Buffer.from("conteudo-do-pdf")) }));
vi.mock("@resources/storage/services/reportStorage.service", () => ({
  reportStorageService: { uploadReportFile: vi.fn(async () => undefined) },
  buildReportStorageKey: vi.fn(() => "reports/r1.pdf"),
}));
vi.mock("@domains/events/helpers/loadEventWithMembers.helper", () => ({ getEventWithMembers: vi.fn(async () => null) }));
vi.mock("@domains/reports/helpers/emitReportUpdate.helper", () => ({ emitReportUpdate: vi.fn() }));

import { aggregateReportData } from "@domains/reports/services/reportAggregation.service";
import { reportStorageService } from "@resources/storage/services/reportStorage.service";
import { emitReportUpdate } from "@domains/reports/helpers/emitReportUpdate.helper";
import { generateReportProcessor } from "./generateReport.processor";

const makeReport = (over: FakeReport = {}): FakeReport => {
  const report: FakeReport = {
    _id: "r1",
    status: "requested",
    type: "event",
    format: "pdf",
    persistRequested: false,
    generationAttempts: 0,
    eventId: null,
    appearance: null,
    filters: { eventId: null, projectId: null, evaluationId: null },
    ...over,
  };
  report.save = vi.fn(async () => {
    state.history.push(report.status);
  });
  return report;
};
const job = (data: Record<string, unknown>) => ({ data }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  state.history = [];
  state.report = makeReport();
});

describe("idempotência", () => {
  it.each(["ready", "persisted", "expired", "failed"])("relatório %s não é gerado de novo (job duplicado/tardio)", async (status) => {
    state.report = makeReport({ status });

    await generateReportProcessor(job({ reportId: "r1", persist: true }));

    expect(aggregateReportData).not.toHaveBeenCalled();
    expect(reportStorageService.uploadReportFile).not.toHaveBeenCalled();
    expect(state.report!.save).not.toHaveBeenCalled();
    expect(state.report!.status).toBe(status);
    expect(emitReportUpdate).not.toHaveBeenCalled();
  });

  it("relatório inexistente: no-op", async () => {
    state.report = null;
    await expect(generateReportProcessor(job({ reportId: "sumiu", persist: true }))).resolves.toBeUndefined();
    expect(aggregateReportData).not.toHaveBeenCalled();
  });
});

describe("geração", () => {
  it("requested → generating (tentativa 1) → persisted, e avisa a room a cada mudança", async () => {
    await generateReportProcessor(job({ reportId: "r1", persist: true }));

    expect(state.history).toEqual(["generating", "persisted"]);
    expect(state.report).toMatchObject({ status: "persisted", generationAttempts: 1, expiresAt: null, storageKey: "reports/r1.pdf" });
    expect(emitReportUpdate).toHaveBeenCalledTimes(2);
  });

  it("persist=false vira `ready` com expiração em ~1 h", async () => {
    const before = Date.now();
    await generateReportProcessor(job({ reportId: "r1", persist: false }));

    expect(state.report!.status).toBe("ready");
    const ttl = (state.report!.expiresAt as Date).getTime() - before;
    expect(ttl).toBeGreaterThanOrEqual(60 * 60 * 1000 - 1000);
    expect(ttl).toBeLessThanOrEqual(60 * 60 * 1000 + 5000);
  });

  it("job sem `persist` no payload usa o `persistRequested` gravado no documento (recuperação)", async () => {
    state.report = makeReport({ persistRequested: true });
    await generateReportProcessor(job({ reportId: "r1" }));
    expect(state.report!.status).toBe("persisted");

    state.report = makeReport({ persistRequested: false });
    await generateReportProcessor(job({ reportId: "r1" }));
    expect(state.report!.status).toBe("ready");
  });

  it("relatório reaberto pela recuperação (estava `generating`) é gerado e conta a nova tentativa", async () => {
    state.report = makeReport({ status: "generating", generationAttempts: 1 });

    await generateReportProcessor(job({ reportId: "r1", persist: true }));

    expect(state.report!.generationAttempts).toBe(2);
    expect(state.report!.status).toBe("persisted");
  });

  it("falha na geração: marca `failed` com a mensagem e ainda conta a tentativa (o job não quebra)", async () => {
    vi.mocked(aggregateReportData).mockRejectedValueOnce(new Error("agregação quebrou"));

    await expect(generateReportProcessor(job({ reportId: "r1", persist: true }))).resolves.toBeUndefined();

    expect(state.history).toEqual(["generating", "failed"]);
    expect(state.report).toMatchObject({ status: "failed", errorMessage: "agregação quebrou", generationAttempts: 1 });
    expect(reportStorageService.uploadReportFile).not.toHaveBeenCalled();
  });

  it("falha desconhecida (não-Error) ganha mensagem padrão", async () => {
    vi.mocked(aggregateReportData).mockRejectedValueOnce("string solta");
    await generateReportProcessor(job({ reportId: "r1", persist: true }));
    expect(state.report!.errorMessage).toBe("Falha desconhecida na geração do relatório.");
  });
});
