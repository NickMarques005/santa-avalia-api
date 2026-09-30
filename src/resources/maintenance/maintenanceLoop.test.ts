import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAINTENANCE_TICK_MS,
  registerMaintenanceTask,
  resetMaintenanceLoopForTests,
  runDueMaintenanceTasks,
  startMaintenanceLoop,
  stopMaintenanceLoop,
} from "./maintenanceLoop";

const T0 = 1_800_000_000_000;
const SEC = 1000;
const MIN = 60 * SEC;

beforeEach(() => {
  resetMaintenanceLoopForTests();
});
afterEach(() => {
  resetMaintenanceLoopForTests();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("runDueMaintenanceTasks", () => {
  it("roda já as tarefas runOnBoot e só depois de everyMs as demais", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    const boot = vi.fn(async () => undefined);
    const later = vi.fn(async () => undefined);
    registerMaintenanceTask({ name: "boot", everyMs: MIN, runOnBoot: true, run: boot });
    registerMaintenanceTask({ name: "later", everyMs: MIN, run: later });

    expect(await runDueMaintenanceTasks(T0)).toEqual(["boot"]);
    expect(await runDueMaintenanceTasks(T0 + 59 * SEC)).toEqual([]);
    expect(await runDueMaintenanceTasks(T0 + MIN)).toEqual(["boot", "later"]);
    expect(boot).toHaveBeenCalledTimes(2);
    expect(later).toHaveBeenCalledTimes(1);
  });

  it("nunca roda uma tarefa em cima dela mesma (passada lenta não acumula execuções)", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const slow = vi.fn(() => gate);
    registerMaintenanceTask({ name: "slow", everyMs: SEC, runOnBoot: true, run: slow });

    const first = runDueMaintenanceTasks(T0);
    expect(await runDueMaintenanceTasks(T0 + 10 * SEC)).toEqual([]); // ainda rodando: pulada
    expect(slow).toHaveBeenCalledTimes(1);

    release();
    await first;
    expect(await runDueMaintenanceTasks(T0 + 10 * SEC)).toEqual(["slow"]); // terminou: volta a ser elegível
    expect(slow).toHaveBeenCalledTimes(2);
  });

  it("erro numa tarefa é registrado e NÃO derruba as outras nem desliga a própria tarefa", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = vi.fn(async () => {
      throw new Error("mongo caiu");
    });
    const healthy = vi.fn(async () => undefined);
    registerMaintenanceTask({ name: "broken", everyMs: SEC, runOnBoot: true, run: broken });
    registerMaintenanceTask({ name: "healthy", everyMs: SEC, runOnBoot: true, run: healthy });

    await expect(runDueMaintenanceTasks(T0)).resolves.toEqual(["broken", "healthy"]);
    expect(healthy).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('"broken"'), expect.any(Error));

    await runDueMaintenanceTasks(T0 + 5 * SEC);
    expect(broken).toHaveBeenCalledTimes(2); // continua sendo tentada nas próximas passadas
  });

  it("uma tarefa que lança de forma SÍNCRONA também é isolada", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const syncThrow = vi.fn((): Promise<unknown> => {
      throw new Error("erro síncrono");
    });
    const other = vi.fn(async () => undefined);
    registerMaintenanceTask({ name: "sync", everyMs: SEC, runOnBoot: true, run: syncThrow });
    registerMaintenanceTask({ name: "other", everyMs: SEC, runOnBoot: true, run: other });

    await runDueMaintenanceTasks(T0);
    expect(other).toHaveBeenCalledTimes(1);
  });

  it("registrar de novo com o mesmo nome substitui a tarefa (sem duplicar)", async () => {
    const a = vi.fn(async () => undefined);
    const b = vi.fn(async () => undefined);
    registerMaintenanceTask({ name: "same", everyMs: SEC, runOnBoot: true, run: a });
    registerMaintenanceTask({ name: "same", everyMs: SEC, runOnBoot: true, run: b });

    await runDueMaintenanceTasks(T0);
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
  });
});

describe("startMaintenanceLoop / stopMaintenanceLoop", () => {
  it("1ª passada já no start; depois só quando a tarefa fica devida; start é idempotente", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    const run = vi.fn(async () => undefined);
    registerMaintenanceTask({ name: "tick", everyMs: MIN, runOnBoot: true, run });

    expect(startMaintenanceLoop()).toBe(true);
    expect(startMaintenanceLoop()).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(MAINTENANCE_TICK_MS * 3); // 45 s: ainda não venceu
    expect(run).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(MAINTENANCE_TICK_MS * 1); // 60 s
    expect(run).toHaveBeenCalledTimes(2);

    await stopMaintenanceLoop();
  });

  it("stop interrompe o loop: nada mais roda depois", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    const run = vi.fn(async () => undefined);
    registerMaintenanceTask({ name: "tick", everyMs: 10 * SEC, runOnBoot: true, run });
    startMaintenanceLoop();
    await vi.advanceTimersByTimeAsync(0);
    await stopMaintenanceLoop();

    await vi.advanceTimersByTimeAsync(10 * MIN);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("stop espera a tarefa em andamento terminar (shutdown limpo)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    registerMaintenanceTask({ name: "busy", everyMs: MIN, runOnBoot: true, run: () => gate });
    startMaintenanceLoop();
    await vi.advanceTimersByTimeAsync(0);

    let stopped = false;
    const stopping = stopMaintenanceLoop().then(() => (stopped = true));
    await vi.advanceTimersByTimeAsync(1000);
    expect(stopped).toBe(false); // ainda esperando a tarefa

    release();
    await stopping;
    expect(stopped).toBe(true);
  });

  it("stop não trava o shutdown se a tarefa nunca termina (limite de 5 s)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    registerMaintenanceTask({ name: "stuck", everyMs: MIN, runOnBoot: true, run: () => new Promise<void>(() => undefined) });
    startMaintenanceLoop();
    await vi.advanceTimersByTimeAsync(0);

    let stopped = false;
    const stopping = stopMaintenanceLoop().then(() => (stopped = true));
    await vi.advanceTimersByTimeAsync(4_900);
    expect(stopped).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    await stopping;
    expect(stopped).toBe(true);
  });

  it("stop sem nada em andamento resolve na hora", async () => {
    startMaintenanceLoop();
    await expect(stopMaintenanceLoop()).resolves.toBeUndefined();
  });
});
