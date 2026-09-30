import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Plumbing dos jobs do ciclo de vida sobre uma fila BullMQ SIMULADA (mesma regra do BullMQ: `add` com jobId
 * já existente é ignorado em silêncio — por isso o sync sempre remove antes): ids, delays, payload, tentativas,
 * idempotência, conferência do `event-end` e detecção de job ausente/desatualizado.
 */

type FakeJob = { name: string; data: any; opts: any };
const fake = vi.hoisted(() => ({
  jobs: new Map<string, FakeJob>(),
  ignoreAdds: false,
  removeError: null as Error | null,
  activeIds: new Set<string>(),
  updateOne: undefined as any,
}));

vi.mock("bullmq", () => ({
  Queue: class {
    async add(name: string, data: unknown, opts: { jobId: string }) {
      if (fake.ignoreAdds || fake.jobs.has(opts.jobId)) return undefined;
      fake.jobs.set(opts.jobId, { name, data, opts });
      return { id: opts.jobId };
    }
    async remove(jobId: string) {
      if (fake.removeError) throw fake.removeError;
      return fake.jobs.delete(jobId) ? 1 : 0;
    }
    async getJob(jobId: string) {
      const job = fake.jobs.get(jobId);
      return job ? { ...job, isActive: async () => fake.activeIds.has(jobId) } : undefined;
    }
  },
}));
vi.mock("@resources/database/redis/redis.connection", () => ({ getBullMQRedisConnection: () => ({}) }));
vi.mock("@domains/events/models/event.model", () => {
  fake.updateOne = vi.fn(() => ({ exec: async () => ({}) }));
  return { AcademicEventModel: { updateOne: fake.updateOne } };
});

import {
  cancelEventLifecycleJobs,
  findMissingLifecycleJobs,
  syncEventLifecycleJobs,
} from "./eventScheduleLifecycle.job";

const NOW = new Date("2026-10-10T12:00:00.000Z");
const HOUR = 3_600_000;
const MIN = 60_000;
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs);
const EVENT_ID = "64b000000000000000000001";

const upcoming = (over: Record<string, unknown> = {}) => ({
  _id: EVENT_ID,
  status: "upcoming",
  isPublished: true,
  effectiveStartAt: at(48 * HOUR),
  effectiveEndAt: at(56 * HOUR),
  ...over,
});

beforeEach(() => {
  fake.jobs.clear();
  fake.ignoreAdds = false;
  fake.removeError = null;
  fake.activeIds.clear();
  fake.updateOne.mockClear();
});

describe("syncEventLifecycleJobs", () => {
  it("cria exatamente o plano: jobId `${kind}:${eventId}`, delay até o horário e payload com scheduledFor", async () => {
    const plan = await syncEventLifecycleJobs(upcoming(), NOW);

    expect(plan.map((p) => p.kind)).toEqual([
      "event-end",
      "event-start",
      "event-reminder-24h",
      "event-reminder-1h",
      "event-ending-soon",
    ]);
    expect([...fake.jobs.keys()].sort()).toEqual(
      [
        `event-end:${EVENT_ID}`,
        `event-start:${EVENT_ID}`,
        `event-reminder-24h:${EVENT_ID}`,
        `event-reminder-1h:${EVENT_ID}`,
        `event-ending-soon:${EVENT_ID}`,
      ].sort(),
    );

    const start = fake.jobs.get(`event-start:${EVENT_ID}`)!;
    expect(start.name).toBe("event-start");
    expect(start.opts.delay).toBe(48 * HOUR);
    expect(start.data).toEqual({ eventId: EVENT_ID, scheduledFor: at(48 * HOUR).toISOString() });

    const reminder = fake.jobs.get(`event-reminder-24h:${EVENT_ID}`)!;
    expect(reminder.opts.delay).toBe(24 * HOUR);
    expect(reminder.data.scheduledFor).toBe(at(48 * HOUR).toISOString()); // motivado pelo início

    const endingSoon = fake.jobs.get(`event-ending-soon:${EVENT_ID}`)!;
    expect(endingSoon.opts.delay).toBe(56 * HOUR - 30 * MIN);
    expect(endingSoon.data.scheduledFor).toBe(at(56 * HOUR).toISOString()); // motivado pelo fim
  });

  it("start/end são críticos (5 tentativas, backoff exponencial, retenção); lembretes têm 3", async () => {
    await syncEventLifecycleJobs(upcoming(), NOW);

    for (const kind of ["event-start", "event-end"]) {
      const { opts } = fake.jobs.get(`${kind}:${EVENT_ID}`)!;
      expect(opts.attempts).toBe(5);
      expect(opts.backoff).toEqual({ type: "exponential", delay: 5000 });
      expect(opts.removeOnComplete).toMatchObject({ age: expect.any(Number) });
      expect(opts.removeOnFail).toMatchObject({ age: expect.any(Number) });
    }
    for (const kind of ["event-reminder-24h", "event-reminder-1h", "event-ending-soon"]) {
      expect(fake.jobs.get(`${kind}:${EVENT_ID}`)!.opts.attempts).toBe(3);
    }
  });

  it("início no passado: event-start com delay 0 (dispara já)", async () => {
    await syncEventLifecycleJobs(upcoming({ effectiveStartAt: at(-10 * MIN), effectiveEndAt: at(3 * HOUR) }), NOW);
    expect(fake.jobs.get(`event-start:${EVENT_ID}`)!.opts.delay).toBe(0);
  });

  it("é idempotente e SUBSTITUI jobs antigos (BullMQ ignoraria o add de um jobId existente)", async () => {
    await syncEventLifecycleJobs(upcoming(), NOW);
    const extended = upcoming({ status: "in_progress", extendedEndAt: at(60 * HOUR) });
    await syncEventLifecycleJobs(extended, NOW);

    const end = fake.jobs.get(`event-end:${EVENT_ID}`)!;
    expect(end.opts.delay).toBe(60 * HOUR);
    expect(end.data.scheduledFor).toBe(at(60 * HOUR).toISOString());
    // in_progress não tem mais start nem lembretes: os do plano anterior foram removidos
    expect(fake.jobs.has(`event-start:${EVENT_ID}`)).toBe(false);
    expect(fake.jobs.has(`event-reminder-1h:${EVENT_ID}`)).toBe(false);
  });

  it("evento não agendável (despublicado, arquivado, encerrado…) fica sem nenhum job", async () => {
    await syncEventLifecycleJobs(upcoming(), NOW);
    expect(fake.jobs.size).toBeGreaterThan(0);

    await syncEventLifecycleJobs(upcoming({ isArchived: true }), NOW);
    expect(fake.jobs.size).toBe(0);
    expect(fake.updateOne).toHaveBeenCalledTimes(1); // só o 1º sync marcou jobsSyncedAt
  });

  it("lança se o event-end não puder ser confirmado (quem publica desfaz a publicação)", async () => {
    fake.ignoreAdds = true;
    await expect(syncEventLifecycleJobs(upcoming(), NOW)).rejects.toThrow(/event-end/);
  });

  it("marca jobsSyncedAt no evento depois de sincronizar", async () => {
    await syncEventLifecycleJobs(upcoming(), NOW);
    expect(fake.updateOne).toHaveBeenCalledWith({ _id: EVENT_ID }, { $set: { "lifecycle.jobsSyncedAt": expect.any(Date) } });
  });

  it("exige id no documento recebido", async () => {
    await expect(syncEventLifecycleJobs({ status: "upcoming", isPublished: true } as never, NOW)).rejects.toThrow(/sem id/);
  });
});

describe("cancelEventLifecycleJobs", () => {
  it("remove os 5 jobs do evento", async () => {
    await syncEventLifecycleJobs(upcoming(), NOW);
    await cancelEventLifecycleJobs(EVENT_ID);
    expect(fake.jobs.size).toBe(0);
  });

  it("ignora o erro de remover um job em execução (o processador reconfere o status e vira no-op)", async () => {
    await syncEventLifecycleJobs(upcoming(), NOW);
    fake.removeError = new Error("job is locked");
    fake.activeIds = new Set(["event-start", "event-end", "event-reminder-24h", "event-reminder-1h", "event-ending-soon"].map((k) => `${k}:${EVENT_ID}`));
    await expect(cancelEventLifecycleJobs(EVENT_ID)).resolves.toBeUndefined();
  });

  it("propaga qualquer outro erro de remoção", async () => {
    await syncEventLifecycleJobs(upcoming(), NOW);
    fake.removeError = new Error("redis fora");
    await expect(cancelEventLifecycleJobs(EVENT_ID)).rejects.toThrow("redis fora");
  });
});

describe("findMissingLifecycleJobs", () => {
  it("nenhum ausente quando tudo foi sincronizado", async () => {
    await syncEventLifecycleJobs(upcoming(), NOW);
    expect(await findMissingLifecycleJobs(EVENT_ID, upcoming(), NOW)).toEqual([]);
  });

  it("aponta o job que o Redis perdeu", async () => {
    await syncEventLifecycleJobs(upcoming(), NOW);
    fake.jobs.delete(`event-end:${EVENT_ID}`);
    const missing = await findMissingLifecycleJobs(EVENT_ID, upcoming(), NOW);
    expect(missing.map((m) => m.kind)).toEqual(["event-end"]);
  });

  it("aponta job com horário desatualizado (prorrogação cujo reagendamento falhou)", async () => {
    await syncEventLifecycleJobs(upcoming({ status: "in_progress" }), NOW);
    const extended = upcoming({ status: "in_progress", extendedEndAt: at(60 * HOUR) });
    const missing = await findMissingLifecycleJobs(EVENT_ID, extended, NOW);
    expect(missing.map((m) => m.kind).sort()).toEqual(["event-end", "event-ending-soon"]);
  });

  it("aponta job legado (pré-Fase 2, sem scheduledFor) para ser recriado com o payload novo", async () => {
    await syncEventLifecycleJobs(upcoming(), NOW);
    fake.jobs.get(`event-end:${EVENT_ID}`)!.data = { eventId: EVENT_ID };
    const missing = await findMissingLifecycleJobs(EVENT_ID, upcoming(), NOW);
    expect(missing.map((m) => m.kind)).toEqual(["event-end"]);
  });

  it("evento não agendável não tem jobs esperados", async () => {
    expect(await findMissingLifecycleJobs(EVENT_ID, upcoming({ status: "completed" }), NOW)).toEqual([]);
  });
});
