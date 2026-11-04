import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Integração do que torna o sistema independente do Redis: o loop REAL (`maintenanceLoop`) com timers falsos dirigindo
 * as tarefas registradas por `startBackgroundMaintenance` (domínio/Redis simulados). Prova a cadência de cada tarefa,
 * que uma tarefa quebrada não atrapalha as outras e que o watchdog dos schedulers continua reafirmando-os.
 */

const fakes = vi.hoisted(() => ({
  lifecycle: vi.fn(async () => undefined),
  tasks: vi.fn(async () => undefined),
  sessionActivity: vi.fn(async () => undefined),
  evaluationNotices: vi.fn(async () => undefined),
  projectResults: vi.fn(async () => undefined),
  reports: vi.fn(async () => undefined),
  presence: vi.fn(async (_io?: unknown) => undefined),
  ensure: vi.fn(async (_opts?: unknown) => 9),
  clean: vi.fn(async () => []),
  removeLegacy: vi.fn(async () => false),
  info: vi.fn(async (section: string) =>
    section === "memory"
      ? "used_memory:6804000\r\nmaxmemory:0\r\nmaxmemory_policy:noeviction\r\n"
      : "aof_enabled:1\r\nrdb_last_save_time:0\r\n",
  ),
}));

vi.mock("@config/environment", () => ({ ENV: { REDIS_MAX_MEMORY_MB: 30 } }));
vi.mock("@resources/database/redis/redis.connection", () => ({ getRedisDatabase: () => ({ info: fakes.info }) }));
vi.mock("@utils/queues/cleanCompletedJobs", () => ({ cleanAllQueues: fakes.clean }));
vi.mock("@resources/queues/repeatableSchedulers", () => ({
  ensureRepeatableSchedulers: fakes.ensure,
  removeLegacyEventLifecycleReconciler: fakes.removeLegacy,
}));
vi.mock("@domains/events/services/eventLifecycleReconciler.service", () => ({ runEventLifecycleReconciler: fakes.lifecycle }));
vi.mock("@domains/events/services/eventSessionActivity.service", () => ({ runSessionActivitySweep: fakes.sessionActivity }));
vi.mock("@domains/tasks/services/taskReminder.service", () => ({ runTaskReminderSweep: fakes.tasks }));
vi.mock("@domains/evaluations/services/evaluationReminders.service", () => ({ runEvaluationNotificationSweeps: fakes.evaluationNotices }));
vi.mock("@domains/evaluations/services/consolidation.service", () => ({ runProjectResultsSweep: fakes.projectResults }));
vi.mock("@domains/reports/services/reportRecovery.service", () => ({ runStuckReportSweep: fakes.reports }));
vi.mock("@resources/socket", () => ({ getSocketIO: () => ({ io: true }) }));
vi.mock("@resources/socket/handlers/event.handler", () => ({ runEventPresenceHeartbeat: fakes.presence }));

import { MAINTENANCE_SCHEDULE, startBackgroundMaintenance } from "./backgroundMaintenance";
import { resetMaintenanceLoopForTests, stopMaintenanceLoop } from "./maintenanceLoop";

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;

const counts = () => ({
  lifecycle: fakes.lifecycle.mock.calls.length,
  tasks: fakes.tasks.mock.calls.length,
  evaluationNotices: fakes.evaluationNotices.mock.calls.length,
  reports: fakes.reports.mock.calls.length,
  presence: fakes.presence.mock.calls.length,
  ensure: fakes.ensure.mock.calls.length,
  clean: fakes.clean.mock.calls.length,
  health: fakes.info.mock.calls.filter(([section]) => section === "memory").length,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_800_000_000_000);
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  resetMaintenanceLoopForTests();
});
afterEach(async () => {
  await stopMaintenanceLoop();
  resetMaintenanceLoopForTests();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("agenda das tarefas", () => {
  it("no boot rodam só as runOnBoot (ciclo de vida, limpeza de filas, saúde do Redis)", async () => {
    await startBackgroundMaintenance();
    await vi.advanceTimersByTimeAsync(0);

    expect(counts()).toEqual({ lifecycle: 1, tasks: 0, evaluationNotices: 0, reports: 0, presence: 0, ensure: 0, clean: 1, health: 1 });
  });

  it("cadência: ciclo de vida e tarefas a cada 1 min, relatórios a cada 2, saúde a cada 5, schedulers a cada 10", async () => {
    await startBackgroundMaintenance();
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(1 * MIN);
    expect(counts()).toMatchObject({ lifecycle: 2, tasks: 1, evaluationNotices: 1, reports: 0 });

    await vi.advanceTimersByTimeAsync(1 * MIN); // 2 min
    expect(counts()).toMatchObject({ lifecycle: 3, tasks: 2, evaluationNotices: 2, reports: 1 });

    await vi.advanceTimersByTimeAsync(3 * MIN); // 5 min
    expect(counts()).toMatchObject({ lifecycle: 6, tasks: 5, evaluationNotices: 5, reports: 2, health: 2, ensure: 0 });

    await vi.advanceTimersByTimeAsync(5 * MIN); // 10 min
    expect(counts()).toMatchObject({ lifecycle: 11, health: 3, ensure: 1 });
  });

  it("o batimento da presença roda a cada 30 s (não no boot) com o Socket.IO da API", async () => {
    await startBackgroundMaintenance();
    await vi.advanceTimersByTimeAsync(0);
    expect(fakes.presence).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(30 * SEC);
    expect(fakes.presence).toHaveBeenCalledTimes(1);
    expect(fakes.presence).toHaveBeenCalledWith({ io: true });

    await vi.advanceTimersByTimeAsync(2 * MIN);
    expect(fakes.presence).toHaveBeenCalledTimes(5);
  });

  it("a limpeza de filas roda no boot e de novo só depois de 6 h", async () => {
    await startBackgroundMaintenance();
    await vi.advanceTimersByTimeAsync(6 * HOUR - MIN);
    expect(counts().clean).toBe(1);

    await vi.advanceTimersByTimeAsync(MIN);
    expect(counts().clean).toBe(2);
  });

  it("o intervalo de cada tarefa segue a tabela documentada", () => {
    const every = Object.fromEntries(Object.values(MAINTENANCE_SCHEDULE).map((t) => [t.name, t.everyMs]));
    expect(every).toEqual({
      "event-presence": 30 * SEC,
      "event-lifecycle": 1 * MIN,
      "session-activity": 1 * MIN,
      "task-reminders": 1 * MIN,
      "evaluation-notices": 1 * MIN,
      "project-results": 15 * SEC,
      "stuck-reports": 2 * MIN,
      "ensure-schedulers": 10 * MIN,
      "queue-clean": 6 * HOUR,
      "redis-health": 5 * MIN,
    });
  });
});

describe("Redis zerado com a API no ar (o motivo de tudo isto existir)", () => {
  it("o watchdog reafirma os schedulers repetíveis a cada 10 min, em modo silencioso, para sempre", async () => {
    await startBackgroundMaintenance();
    await vi.advanceTimersByTimeAsync(30 * MIN);

    expect(fakes.ensure).toHaveBeenCalledTimes(3);
    expect(fakes.ensure).toHaveBeenCalledWith({ quiet: true });
  });

  it("o ciclo de vida continua reconciliando todo minuto mesmo sem nenhum job/scheduler no Redis", async () => {
    await startBackgroundMaintenance();
    await vi.advanceTimersByTimeAsync(10 * MIN);

    // nenhuma dependência do BullMQ: só o loop em processo chamando o reconciliador (1 no boot + 1 por minuto)
    expect(fakes.lifecycle).toHaveBeenCalledTimes(11);
  });
});

describe("robustez", () => {
  it("uma tarefa que quebra (ex.: Mongo oscilou) não atrapalha as demais nem deixa de ser tentada de novo", async () => {
    fakes.tasks.mockRejectedValue(new Error("mongo oscilou"));
    await startBackgroundMaintenance();
    await vi.advanceTimersByTimeAsync(5 * MIN);

    expect(fakes.tasks).toHaveBeenCalledTimes(5); // continua tentando todo minuto
    expect(fakes.lifecycle).toHaveBeenCalledTimes(6); // e as outras seguem normais
    expect(fakes.reports).toHaveBeenCalledTimes(2);
    expect(fakes.evaluationNotices).toHaveBeenCalledTimes(5);
  });

  it("o recálculo dos resultados roda a cada 15 s (não no boot) e, se quebrar, é tentado de novo sem derrubar o resto", async () => {
    fakes.projectResults.mockRejectedValueOnce(new Error("mongo oscilou"));
    await startBackgroundMaintenance();
    expect(fakes.projectResults).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(MIN);
    expect(fakes.projectResults).toHaveBeenCalledTimes(4);
    expect(fakes.lifecycle).toHaveBeenCalledTimes(2);
  });

  it("os avisos de avaliação quebrarem (ex.: Mongo oscilou) não derruba o resto e a varredura é tentada de novo", async () => {
    fakes.evaluationNotices.mockRejectedValue(new Error("mongo oscilou"));
    await startBackgroundMaintenance();
    await vi.advanceTimersByTimeAsync(3 * MIN);

    expect(fakes.evaluationNotices).toHaveBeenCalledTimes(3);
    expect(fakes.lifecycle).toHaveBeenCalledTimes(4);
    expect(fakes.tasks).toHaveBeenCalledTimes(3);
  });

  it("falha ao remover a fila legada NÃO impede o loop de subir", async () => {
    fakes.removeLegacy.mockRejectedValueOnce(new Error("redis fora"));

    await expect(startBackgroundMaintenance()).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(0);
    expect(fakes.lifecycle).toHaveBeenCalledTimes(1);
  });

  it("a fila legada é tratada ANTES de registrar/iniciar as tarefas", async () => {
    await startBackgroundMaintenance();
    await vi.advanceTimersByTimeAsync(0);

    expect(fakes.removeLegacy.mock.invocationCallOrder[0]).toBeLessThan(fakes.lifecycle.mock.invocationCallOrder[0]);
  });

  it("o monitor de saúde lê o INFO do Redis (memória e persistência) já no boot", async () => {
    await startBackgroundMaintenance();
    await vi.advanceTimersByTimeAsync(0);

    expect(fakes.info).toHaveBeenCalledWith("memory");
    expect(fakes.info).toHaveBeenCalledWith("persistence");
  });
});
