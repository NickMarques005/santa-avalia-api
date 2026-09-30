import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Recuperação de relatórios presos com o Mongo SUBSTITUÍDO por uma coleção em memória (inclui o bump de `updatedAt`
 * que o `timestamps` do Mongoose faz em todo update) e a fila/socket simulados.
 */

type FakeReport = Record<string, any>;
const db = vi.hoisted(() => ({ reports: [] as FakeReport[], now: new Date() }));

vi.mock("../models/report.model", () => {
  const same = (a: unknown, b: unknown) => String(a) === String(b);
  const time = (v: unknown) => new Date(v as never).getTime();
  const matches = (doc: FakeReport, filter: Record<string, any>): boolean =>
    Object.entries(filter).every(([key, cond]) => {
      const value = doc[key];
      if (cond === null) return value == null;
      if (cond instanceof Date || typeof cond !== "object") return same(value, cond);
      return Object.entries(cond as Record<string, any>).every(([op, arg]) => {
        if (op === "$lt") return value != null && time(value) < time(arg);
        throw new Error(`operador não suportado no fake: ${op}`);
      });
    });
  const chain = (compute: () => unknown) => {
    const c: any = { select: () => c, limit: () => c, lean: () => c, exec: async () => compute() };
    return c;
  };
  // timestamps do Mongoose: todo update bumpa updatedAt
  const apply = (doc: FakeReport, set: FakeReport) => Object.assign(doc, set, { updatedAt: new Date(db.now) });

  return {
    ReportModel: {
      find: vi.fn((filter: Record<string, any>) => chain(() => db.reports.filter((r) => matches(r, filter)).map((r) => structuredClone(r)))),
      findOneAndUpdate: vi.fn((filter: Record<string, any>, update: { $set: FakeReport }) =>
        chain(() => {
          const report = db.reports.find((r) => matches(r, filter));
          if (!report) return null;
          apply(report, update.$set);
          return structuredClone(report);
        }),
      ),
      updateOne: vi.fn((filter: Record<string, any>, update: { $set: FakeReport }) =>
        chain(() => {
          const report = db.reports.find((r) => matches(r, filter));
          if (report) apply(report, update.$set);
          return { modifiedCount: report ? 1 : 0 };
        }),
      ),
    },
  };
});
vi.mock("../helpers/emitReportUpdate.helper", () => ({ emitReportUpdate: vi.fn() }));
vi.mock("@resources/queues/workers/reports/generateReport/generateReport.job", () => ({
  enqueueGenerateReportJob: vi.fn(async () => undefined),
}));

import { enqueueGenerateReportJob } from "@resources/queues/workers/reports/generateReport/generateReport.job";
import { emitReportUpdate } from "../helpers/emitReportUpdate.helper";
import { ReportModel } from "../models/report.model";
import {
  GENERATING_STUCK_AFTER_MS,
  MAX_GENERATION_ATTEMPTS,
  REQUESTED_STUCK_AFTER_MS,
  reconcileStuckReports,
} from "./reportRecovery.service";

const NOW = new Date("2026-10-10T12:00:00.000Z");
const MIN = 60_000;
const ago = (ms: number) => new Date(NOW.getTime() - ms);

const report = (over: FakeReport = {}): FakeReport => ({
  _id: "r1",
  status: "requested",
  persistRequested: true,
  generationAttempts: 0,
  errorMessage: null,
  updatedAt: ago(REQUESTED_STUCK_AFTER_MS + MIN),
  ...over,
});
const stored = (id = "r1") => db.reports.find((r) => r._id === id)!;

beforeEach(() => {
  vi.clearAllMocks();
  db.now = NOW;
  db.reports = [report()];
});

describe("relatório `requested` parado (job perdido)", () => {
  it("reenfileira com o `persist` gravado no documento e bumpa updatedAt", async () => {
    const result = await reconcileStuckReports(NOW);

    expect(result).toEqual({ requeued: 1, failed: 0 });
    expect(enqueueGenerateReportJob).toHaveBeenCalledWith("r1", true);
    expect(stored().status).toBe("requested");
    expect(stored().updatedAt).toEqual(NOW);
  });

  it("respeita o `persistRequested: false` (relatório efêmero não vira permanente)", async () => {
    db.reports = [report({ persistRequested: false })];
    await reconcileStuckReports(NOW);
    expect(enqueueGenerateReportJob).toHaveBeenCalledWith("r1", false);
  });

  it("documento antigo sem o campo cai no padrão efêmero", async () => {
    const legacy = report();
    delete legacy.persistRequested;
    db.reports = [legacy];
    await reconcileStuckReports(NOW);
    expect(enqueueGenerateReportJob).toHaveBeenCalledWith("r1", false);
  });

  it("não mexe em relatório recém-pedido (o worker ainda pode pegar)", async () => {
    db.reports = [report({ updatedAt: ago(REQUESTED_STUCK_AFTER_MS - 1000) })];
    expect(await reconcileStuckReports(NOW)).toEqual({ requeued: 0, failed: 0 });
    expect(enqueueGenerateReportJob).not.toHaveBeenCalled();
  });

  it("uma segunda passada logo depois NÃO reenfileira de novo (updatedAt foi bumpado)", async () => {
    await reconcileStuckReports(NOW);
    vi.mocked(enqueueGenerateReportJob).mockClear();

    expect(await reconcileStuckReports(NOW)).toEqual({ requeued: 0, failed: 0 });
    expect(enqueueGenerateReportJob).not.toHaveBeenCalled();
  });

  it("depois do teto de tentativas marca como failed em vez de insistir", async () => {
    db.reports = [report({ generationAttempts: MAX_GENERATION_ATTEMPTS })];

    expect(await reconcileStuckReports(NOW)).toEqual({ requeued: 0, failed: 1 });
    expect(stored().status).toBe("failed");
    expect(stored().errorMessage).toMatch(/não pôde ser concluída/);
    expect(enqueueGenerateReportJob).not.toHaveBeenCalled();
    expect(emitReportUpdate).toHaveBeenCalledWith(expect.objectContaining({ _id: "r1", status: "failed" }));
  });

  it("falha ao enfileirar (Redis fora) não para a varredura e o relatório fica `requested` para a próxima", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    db.reports = [report({ _id: "a" }), report({ _id: "b" })];
    vi.mocked(enqueueGenerateReportJob).mockRejectedValueOnce(new Error("redis fora")).mockResolvedValueOnce(undefined);

    expect(await reconcileStuckReports(NOW)).toEqual({ requeued: 1, failed: 0 });
    expect(stored("a").status).toBe("requested");
    expect(stored("a").updatedAt).toEqual(ago(REQUESTED_STUCK_AFTER_MS + MIN)); // sem bump: tenta de novo já no próximo tick
  });
});

describe("relatório `generating` parado (worker morreu no meio)", () => {
  const stuckGenerating = (over: FakeReport = {}) =>
    report({ status: "generating", generationAttempts: 1, updatedAt: ago(GENERATING_STUCK_AFTER_MS + MIN), ...over });

  it("reabre como `requested`, avisa a room do relatório e reenfileira", async () => {
    db.reports = [stuckGenerating()];

    expect(await reconcileStuckReports(NOW)).toEqual({ requeued: 1, failed: 0 });
    expect(stored().status).toBe("requested");
    expect(emitReportUpdate).toHaveBeenCalledWith(expect.objectContaining({ _id: "r1", status: "requested" }));
    expect(enqueueGenerateReportJob).toHaveBeenCalledWith("r1", true);
  });

  it("não mexe em geração ainda dentro do prazo (relatório grande pode demorar)", async () => {
    db.reports = [stuckGenerating({ updatedAt: ago(GENERATING_STUCK_AFTER_MS - MIN) })];
    expect(await reconcileStuckReports(NOW)).toEqual({ requeued: 0, failed: 0 });
    expect(stored().status).toBe("generating");
  });

  it("após o teto de tentativas vira failed com mensagem de tempo esgotado", async () => {
    db.reports = [stuckGenerating({ generationAttempts: MAX_GENERATION_ATTEMPTS })];

    expect(await reconcileStuckReports(NOW)).toEqual({ requeued: 0, failed: 1 });
    expect(stored().status).toBe("failed");
    expect(stored().errorMessage).toMatch(/Tempo esgotado/);
  });

  it("outra instância reabriu antes (claim perdido): não enfileira em duplicidade", async () => {
    db.reports = [stuckGenerating()];
    vi.mocked(ReportModel.findOneAndUpdate).mockImplementationOnce((() => ({ exec: async () => null })) as never);

    expect(await reconcileStuckReports(NOW)).toEqual({ requeued: 0, failed: 0 });
    expect(enqueueGenerateReportJob).not.toHaveBeenCalled();
  });
});

describe("relatórios que não são da conta da recuperação", () => {
  it.each(["ready", "persisted", "expired", "failed"])("status %s nunca é tocado", async (status) => {
    db.reports = [report({ status, updatedAt: ago(24 * 60 * MIN) })];

    expect(await reconcileStuckReports(NOW)).toEqual({ requeued: 0, failed: 0 });
    expect(stored().status).toBe(status);
    expect(enqueueGenerateReportJob).not.toHaveBeenCalled();
  });

  it("varredura vazia devolve zeros", async () => {
    db.reports = [];
    expect(await reconcileStuckReports(NOW)).toEqual({ requeued: 0, failed: 0 });
  });
});
