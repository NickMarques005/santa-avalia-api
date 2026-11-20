import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Schedulers das tarefas de manutenção: se o Redis zerar com a API no ar, eles somem e só voltariam no próximo
 * boot — `ensureRepeatableSchedulers` os reafirma. `removeLegacyQueues` apaga filas que ficaram sem worker.
 */

const tasks = vi.hoisted(() => [
  { name: "sample-system-health", pattern: "* * * * *", processor: async () => undefined },
  { name: "cleanup-ephemeral-reports", pattern: "0 * * * *", processor: async () => undefined },
  { name: "purge-trashed-reports", pattern: "0 5 * * *", processor: async () => undefined },
]);

const redis = vi.hoisted(() => ({
  exists: vi.fn(),
  upsert: vi.fn(async (..._args: unknown[]) => undefined),
  removeScheduler: vi.fn(async (..._args: unknown[]) => true),
  queues: [] as { name: string; obliterate: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> }[],
  obliterateErrorOn: null as string | null,
}));

vi.mock("./workers/maintenance/maintenance.tasks", () => ({ MAINTENANCE_QUEUE_NAME: "maintenance", MAINTENANCE_TASKS: tasks, RETIRED_MAINTENANCE_TASKS: ["check-report-schedules"] }));
vi.mock("@resources/queues/queueFactory", () => ({
  createMaintenanceQueue: (name: string) => ({ name, upsertJobScheduler: redis.upsert, removeJobScheduler: redis.removeScheduler }),
}));
vi.mock("@resources/database/redis/redis.connection", () => ({ getBullMQRedisConnection: () => ({ exists: redis.exists }) }));
vi.mock("bullmq", () => ({
  Queue: class {
    name: string;
    obliterate = vi.fn(async () => {
      if (redis.obliterateErrorOn === this.name) throw new Error("redis fora");
    });
    close = vi.fn(async () => undefined);
    constructor(name: string) {
      this.name = name;
      redis.queues.push(this);
    }
  },
}));

import { ensureRepeatableSchedulers, LEGACY_QUEUES, removeLegacyQueues } from "./repeatableSchedulers";

beforeEach(() => {
  vi.clearAllMocks();
  redis.queues.length = 0;
  redis.obliterateErrorOn = null;
  redis.exists.mockReset();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("ensureRepeatableSchedulers", () => {
  it("agenda cada tarefa na fila de manutenção com o próprio nome como id e nome do job", async () => {
    expect(await ensureRepeatableSchedulers({ quiet: true })).toBe(3);

    expect(redis.upsert).toHaveBeenCalledTimes(3);
    expect(redis.upsert).toHaveBeenCalledWith("cleanup-ephemeral-reports", { pattern: "0 * * * *" }, { name: "cleanup-ephemeral-reports" });
  });

  it("remove o scheduler de tarefa aposentada (senão seguiria enfileirando jobs que o worker recusa)", async () => {
    await ensureRepeatableSchedulers({ quiet: true });
    expect(redis.removeScheduler).toHaveBeenCalledWith("check-report-schedules");
  });

  it("um scheduler que falha não impede os outros; devolve só os reafirmados", async () => {
    redis.upsert.mockRejectedValueOnce(new Error("read ECONNRESET"));

    expect(await ensureRepeatableSchedulers({ quiet: true })).toBe(2);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("sample-system-health"), expect.any(Error));
  });

  it("quiet suprime o log; sem opções loga o resumo", async () => {
    await ensureRepeatableSchedulers({ quiet: true });
    expect(console.log).not.toHaveBeenCalled();

    await ensureRepeatableSchedulers();
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining("3/3"));
  });
});

describe("removeLegacyQueues", () => {
  it("inclui o reconciliador antigo e as filas antigas de cada tarefa, nunca a fila de manutenção atual", () => {
    expect(LEGACY_QUEUES).toEqual([
      "event-lifecycle-reconciler",
      "sample-system-health",
      "cleanup-ephemeral-reports",
      "purge-trashed-reports",
      "check-report-schedules", // tarefa aposentada: a fila própria antiga também sai
    ]);
    expect(LEGACY_QUEUES).not.toContain("maintenance");
  });

  it("sem filas legadas no Redis: não cria nenhuma Queue (nenhuma escrita)", async () => {
    redis.exists.mockResolvedValue(0);

    expect(await removeLegacyQueues()).toEqual([]);
    expect(redis.exists).toHaveBeenCalledWith("bull:check-report-schedules:meta", "bull:check-report-schedules:repeat");
    expect(redis.queues).toHaveLength(0);
  });

  it("remove só as filas que existem, com obliterate e close", async () => {
    redis.exists.mockImplementation(async (meta: string) => (meta.includes("check-report-schedules") ? 1 : 0));

    expect(await removeLegacyQueues()).toEqual(["check-report-schedules"]);
    expect(redis.queues).toHaveLength(1);
    expect(redis.queues[0].obliterate).toHaveBeenCalledWith({ force: true });
    expect(redis.queues[0].close).toHaveBeenCalledTimes(1);
  });

  it("falha em uma fila: fecha a conexão dela, loga e segue com as demais", async () => {
    redis.exists.mockResolvedValue(1);
    redis.obliterateErrorOn = "sample-system-health";

    expect(await removeLegacyQueues()).toEqual([
      "event-lifecycle-reconciler",
      "cleanup-ephemeral-reports",
      "purge-trashed-reports",
      "check-report-schedules",
    ]);
    const failed = redis.queues.find((queue) => queue.name === "sample-system-health");
    expect(failed?.close).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("sample-system-health"), expect.any(Error));
  });
});
