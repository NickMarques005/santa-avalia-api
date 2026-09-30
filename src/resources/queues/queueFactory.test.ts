import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Fábrica de filas + limpeza. Regra que protege a memória: TODA fila nasce com retenção limitada (o BullMQ guarda
 * job concluído/falho para sempre por padrão — 10 schedulers × ~340 jobs/dia estouram 30 MB em meses).
 */

type FakeQueueInstance = { name: string; opts: any; clean: ReturnType<typeof vi.fn> };
const fake = vi.hoisted(() => ({
  queues: [] as any[],
  /** `${fila}:${tipo}` -> tamanhos dos lotes que `clean` devolve, em ordem (o último precisa ser < 500). */
  cleanPlan: new Map<string, number[]>(),
  scan: vi.fn(),
}));

vi.mock("bullmq", () => ({
  Queue: class {
    name: string;
    opts: any;
    clean = vi.fn(async (_grace: number, _limit: number, type: string) => {
      const plan = fake.cleanPlan.get(`${this.name}:${type}`) ?? [0];
      const size = plan.length > 1 ? plan.shift()! : plan[0];
      return Array.from({ length: size }, (_, i) => `job-${i}`);
    });
    constructor(name: string, opts: any) {
      this.name = name;
      this.opts = opts;
      fake.queues.push(this);
    }
  },
}));
vi.mock("@resources/database/redis/redis.connection", () => ({
  getBullMQRedisConnection: () => ({ scan: fake.scan, marker: "shared-connection" }),
}));

type Factory = typeof import("./queueFactory");
type Cleaner = typeof import("@utils/queues/cleanCompletedJobs");
let factory: Factory;
let cleaner: Cleaner;

const DAY_MS = 24 * 60 * 60 * 1000;

beforeEach(async () => {
  vi.resetModules();
  fake.queues.length = 0;
  fake.cleanPlan.clear();
  fake.scan.mockReset();
  factory = await import("./queueFactory");
  cleaner = await import("@utils/queues/cleanCompletedJobs");
});

describe("createQueue", () => {
  it("aplica retenção limitada por padrão (concluídos 1 h/100, falhos 7 d/200) e usa a conexão compartilhada", () => {
    const queue = factory.createQueue("minha-fila") as unknown as FakeQueueInstance;

    expect(queue.name).toBe("minha-fila");
    expect(queue.opts.connection).toMatchObject({ marker: "shared-connection" });
    expect(queue.opts.defaultJobOptions).toEqual({
      removeOnComplete: { age: 3600, count: 100 },
      removeOnFail: { age: 7 * 24 * 3600, count: 200 },
    });
  });

  it("devolve a MESMA instância para o mesmo nome (registro) e instâncias distintas para nomes distintos", () => {
    const a1 = factory.createQueue("a");
    const a2 = factory.createQueue("a");
    const b = factory.createQueue("b");

    expect(a1).toBe(a2);
    expect(a1).not.toBe(b);
    expect(fake.queues).toHaveLength(2);
    expect(factory.getRegisteredQueues().map((q) => q.name)).toEqual(["a", "b"]);
  });

  it("opções próprias são mescladas por cima do padrão, sem perder a retenção", () => {
    const queue = factory.createQueue("c", { defaultJobOptions: { attempts: 5 } }) as unknown as FakeQueueInstance;

    expect(queue.opts.defaultJobOptions).toMatchObject({ attempts: 5, removeOnComplete: { count: 100 }, removeOnFail: { count: 200 } });
  });

  it("createMaintenanceQueue: 3 tentativas com backoff exponencial e retenção enxuta", () => {
    const queue = factory.createMaintenanceQueue("limpeza") as unknown as FakeQueueInstance;

    expect(queue.opts.defaultJobOptions).toEqual({
      attempts: 3,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: { age: 3600, count: 20 },
      removeOnFail: { age: 7 * 24 * 3600, count: 50 },
    });
  });

  it("NENHUM padrão exportado guarda jobs para sempre (sem `false`, com idade E contagem)", () => {
    for (const retention of [factory.DEFAULT_JOB_RETENTION, factory.MAINTENANCE_JOB_OPTIONS]) {
      for (const key of ["removeOnComplete", "removeOnFail"] as const) {
        const value = retention[key] as { age: number; count: number };
        expect(value).toEqual({ age: expect.any(Number), count: expect.any(Number) });
        expect(value.age).toBeGreaterThan(0);
        expect(value.count).toBeGreaterThan(0);
      }
    }
  });
});

describe("discoverQueueNames", () => {
  it("varre o SCAN em várias páginas, deduplica e ignora o que não é `bull:<fila>:meta`", async () => {
    fake.scan
      .mockResolvedValueOnce(["17", ["bull:alpha:meta", "bull:beta:meta"]])
      .mockResolvedValueOnce(["0", ["bull:alpha:meta", "bull:gama:meta"]]);

    expect((await cleaner.discoverQueueNames()).sort()).toEqual(["alpha", "beta", "gama"]);
    expect(fake.scan).toHaveBeenNthCalledWith(1, "0", "MATCH", "bull:*:meta", "COUNT", 500);
    expect(fake.scan).toHaveBeenNthCalledWith(2, "17", "MATCH", "bull:*:meta", "COUNT", 500);
  });
});

describe("cleanAllQueues", () => {
  it("registra as filas descobertas no Redis (mesmo as que este processo nunca usou) e limpa todas", async () => {
    factory.createQueue("ja-usada");
    fake.scan.mockResolvedValueOnce(["0", ["bull:ja-usada:meta", "bull:legada:meta"]]);

    const reports = await cleaner.cleanAllQueues();

    expect(reports.map((r) => r.queue).sort()).toEqual(["ja-usada", "legada"]);
    expect(fake.queues).toHaveLength(2); // a já usada não foi recriada
  });

  it("concluídos com 24 h de folga (cobre o dedupe de notificações) e falhos com 7 dias", async () => {
    fake.scan.mockResolvedValueOnce(["0", ["bull:fila:meta"]]);
    await cleaner.cleanAllQueues();

    const queue = fake.queues[0] as FakeQueueInstance;
    expect(queue.clean).toHaveBeenCalledWith(DAY_MS, 500, "completed");
    expect(queue.clean).toHaveBeenCalledWith(7 * DAY_MS, 500, "failed");
  });

  it("drena em lotes até esgotar (acúmulo grande não fica pela metade) e reporta as contagens", async () => {
    fake.scan.mockResolvedValueOnce(["0", ["bull:cleanup-expired-event-invitations:meta"]]);
    fake.cleanPlan.set("cleanup-expired-event-invitations:completed", [500, 500, 120]);
    fake.cleanPlan.set("cleanup-expired-event-invitations:failed", [3]);

    const [report] = await cleaner.cleanAllQueues();

    expect(report).toEqual({ queue: "cleanup-expired-event-invitations", completed: 1120, failed: 3 });
    const queue = fake.queues[0] as FakeQueueInstance;
    expect(queue.clean.mock.calls.filter(([, , type]) => type === "completed")).toHaveLength(3);
  });

  it("sem nada a limpar devolve zeros e não loga", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    fake.scan.mockResolvedValueOnce(["0", ["bull:vazia:meta"]]);

    expect(await cleaner.cleanAllQueues()).toEqual([{ queue: "vazia", completed: 0, failed: 0 }]);
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
