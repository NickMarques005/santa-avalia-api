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
  reportStorageService: { uploadReportFile: vi.fn(async () => undefined), uploadReportPreview: vi.fn(async () => undefined) },
  buildReportStorageKey: vi.fn(() => "reports/r1.pdf"),
}));
vi.mock("@domains/events/helpers/loadEventWithMembers.helper", () => ({ getEventWithMembers: vi.fn(async () => null) }));
vi.mock("@domains/reports/helpers/emitReportUpdate.helper", () => ({ emitReportUpdate: vi.fn() }));
vi.mock("@domains/reports/services/reportReady.service", () => ({ announceReportReady: vi.fn(async () => undefined) }));
vi.mock("@domains/assets/services/asset.service", () => ({ AssetService: { incrementAssetReference: vi.fn(async () => undefined) } }));
vi.mock("@domains/events/services/eventMainTasks.service", () => ({ checkMainTaskProgressIfPending: vi.fn(async () => undefined) }));

import { aggregateReportData } from "@domains/reports/services/reportAggregation.service";
import { reportStorageService } from "@resources/storage/services/reportStorage.service";
import { emitReportUpdate } from "@domains/reports/helpers/emitReportUpdate.helper";
import { announceReportReady } from "@domains/reports/services/reportReady.service";
import { getEventWithMembers } from "@domains/events/helpers/loadEventWithMembers.helper";
import { AssetService } from "@domains/assets/services/asset.service";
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

describe("aparência (campo a campo)", () => {
  const eventWith = (appearance: Record<string, unknown>) =>
    vi.mocked(getEventWithMembers).mockResolvedValue({ settings: { reports: { appearance } } } as never);
  const EVENT_LOGO = { logoImageId: "santaavalia/reports/logos/evento.png", logoUrl: "https://cdn.exemplo.com/evento.png" };
  const OWN_LOGO = { logoImageId: "santaavalia/reports/logos/outra.png", logoUrl: "https://cdn.exemplo.com/outra.png" };

  beforeEach(() => vi.mocked(AssetService.incrementAssetReference).mockClear());

  it("override só da cor mantém a logo do evento e conta a referência do relatório", async () => {
    eventWith({ primaryColor: "#111111", ...EVENT_LOGO });
    state.report = makeReport({ eventId: "e1", appearance: { primaryColor: "#abcdef" } });

    await generateReportProcessor(job({ reportId: "r1", persist: true }));

    expect(state.report!.appearance).toEqual({ primaryColor: "#abcdef", ...EVENT_LOGO, showLogo: undefined, tableTheme: undefined });
    expect(AssetService.incrementAssetReference).toHaveBeenCalledWith(EVENT_LOGO.logoImageId, "report-logo");
  });

  it("sem override usa o default do evento; logo própria vence a do evento (e não conta de novo — já foi contada no pedido)", async () => {
    eventWith({ primaryColor: "#111111", ...EVENT_LOGO });
    state.report = makeReport({ eventId: "e1", appearance: null });
    await generateReportProcessor(job({ reportId: "r1", persist: true }));
    expect(state.report!.appearance).toMatchObject({ primaryColor: "#111111", ...EVENT_LOGO });

    vi.mocked(AssetService.incrementAssetReference).mockClear();
    state.report = makeReport({ eventId: "e1", appearance: { ...OWN_LOGO, tableTheme: "ocean" } });
    await generateReportProcessor(job({ reportId: "r1", persist: true }));
    expect(state.report!.appearance).toMatchObject({ primaryColor: "#111111", ...OWN_LOGO, tableTheme: "ocean" });
    expect(AssetService.incrementAssetReference).not.toHaveBeenCalled();
  });

  it("\"sem logo\" no evento vale para os relatórios dele; a geração pode sobrescrever", async () => {
    eventWith({ ...EVENT_LOGO, showLogo: false });
    state.report = makeReport({ eventId: "e1", appearance: null });
    await generateReportProcessor(job({ reportId: "r1", persist: true }));
    expect(state.report!.appearance).toMatchObject({ showLogo: false, logoImageId: undefined });
    expect(AssetService.incrementAssetReference).not.toHaveBeenCalled();

    state.report = makeReport({ eventId: "e1", appearance: { ...OWN_LOGO, showLogo: true } });
    await generateReportProcessor(job({ reportId: "r1", persist: true }));
    expect(state.report!.appearance).toMatchObject({ showLogo: true, ...OWN_LOGO });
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

  it("falha na geração: marca `failed` com mensagem segura (sem o texto do erro) e ainda conta a tentativa (o job não quebra)", async () => {
    vi.mocked(aggregateReportData).mockRejectedValueOnce(new Error("agregação quebrou"));

    await expect(generateReportProcessor(job({ reportId: "r1", persist: true }))).resolves.toBeUndefined();

    expect(state.history).toEqual(["generating", "failed"]);
    expect(state.report).toMatchObject({
      status: "failed",
      errorMessage: "Não foi possível gerar o relatório. Tente novamente.",
      generationAttempts: 1,
    });
    expect(state.report!.errorMessage).not.toContain("agregação quebrou");
    expect(reportStorageService.uploadReportFile).not.toHaveBeenCalled();
  });

  it("falha desconhecida (não-Error) também ganha a mensagem padrão", async () => {
    vi.mocked(aggregateReportData).mockRejectedValueOnce("string solta");
    await generateReportProcessor(job({ reportId: "r1", persist: true }));
    expect(state.report!.errorMessage).toBe("Não foi possível gerar o relatório. Tente novamente.");
  });
});

describe("anúncio do relatório pronto (D7.10)", () => {
  it("depois de gerar, anuncia com o estado final do documento", async () => {
    state.report = makeReport({ title: "Relatório do evento", autoGenerated: true, eventId: "ev1", eventName: "Feira", createdBy: "u1" });

    await generateReportProcessor(job({ reportId: "r1", persist: true }));

    expect(announceReportReady).toHaveBeenCalledWith(
      expect.objectContaining({ id: "r1", status: "persisted", autoGenerated: true, eventId: "ev1", createdBy: "u1", title: "Relatório do evento" }),
    );
  });

  it("falha na geração NÃO anuncia", async () => {
    vi.mocked(aggregateReportData).mockRejectedValueOnce(new Error("quebrou"));
    await generateReportProcessor(job({ reportId: "r1", persist: true }));
    expect(announceReportReady).not.toHaveBeenCalled();
  });

  it("erro ao anunciar nunca derruba nem desfaz o relatório gerado", async () => {
    vi.mocked(announceReportReady).mockRejectedValueOnce(new Error("redis fora"));

    await expect(generateReportProcessor(job({ reportId: "r1", persist: true }))).resolves.toBeUndefined();
    expect(state.report!.status).toBe("persisted");
  });
});
