import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Enfileiramento da geração de relatório: jobId determinístico (a recuperação reenfileira o MESMO relatório sem criar
 * um segundo job) e remoção de job finalizado com o mesmo id (o BullMQ ignora em silêncio um `add` de jobId existente,
 * inclusive de um job já FALHO retido por 7 dias — sem isso, reenfileirar depois de uma falha não faria nada).
 */

const queue = vi.hoisted(() => ({
  jobs: new Map<string, { state: string; remove: ReturnType<typeof import("vitest").vi.fn> }>(),
  getJob: undefined as any,
  add: undefined as any,
}));
vi.mock("@resources/queues/queueFactory", async () => {
  const { vi: v } = await import("vitest");
  queue.getJob = v.fn(async (id: string) => {
    const job = queue.jobs.get(id);
    return job ? { getState: async () => job.state, remove: job.remove } : undefined;
  });
  queue.add = v.fn(async () => undefined);
  return {
    createQueue: () => ({ getJob: queue.getJob, add: queue.add }),
    DEFAULT_JOB_RETENTION: { removeOnComplete: { age: 3600, count: 100 }, removeOnFail: { age: 604800, count: 200 } },
  };
});

import { enqueueGenerateReportJob, generateReportJobId } from "./generateReport.job";

const seedJob = (id: string, state: string) => {
  const remove = vi.fn(async () => undefined);
  queue.jobs.set(id, { state, remove });
  return remove;
};

beforeEach(() => {
  queue.jobs.clear();
  queue.getJob.mockClear();
  queue.add.mockClear();
});

describe("enqueueGenerateReportJob", () => {
  it("usa jobId determinístico por relatório, carrega o persist e limita a retenção de falhos", async () => {
    await enqueueGenerateReportJob("r1", true);

    expect(generateReportJobId("r1")).toBe("generate-report:r1");
    expect(queue.add).toHaveBeenCalledWith(
      "generate-report",
      { reportId: "r1", persist: true },
      { jobId: "generate-report:r1", removeOnComplete: true, removeOnFail: { age: 604800, count: 200 } },
    );
  });

  it("sem job anterior: só adiciona (nada a remover)", async () => {
    await enqueueGenerateReportJob("r1", false);
    expect(queue.add).toHaveBeenCalledTimes(1);
  });

  it.each(["failed", "completed"])("remove o job %s de mesmo id ANTES de adicionar (senão o add seria ignorado)", async (state) => {
    const remove = seedJob("generate-report:r1", state);

    await enqueueGenerateReportJob("r1", true);

    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove.mock.invocationCallOrder[0]).toBeLessThan(queue.add.mock.invocationCallOrder[0]);
  });

  it.each(["waiting", "delayed", "active", "prioritized"])("job %s existente NÃO é removido (o add duplicado é ignorado pelo BullMQ)", async (state) => {
    const remove = seedJob("generate-report:r1", state);

    await enqueueGenerateReportJob("r1", true);

    expect(remove).not.toHaveBeenCalled();
    expect(queue.add).toHaveBeenCalledTimes(1);
  });

  it("ids de relatórios diferentes não interferem entre si", async () => {
    const remove = seedJob("generate-report:outro", "failed");

    await enqueueGenerateReportJob("r1", true);

    expect(remove).not.toHaveBeenCalled();
  });
});
