import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createKeyedThrottle } from "./keyedThrottle";

const INTERVAL = 2_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_800_000_000_000);
});
afterEach(() => {
  vi.useRealTimers();
});

const setup = (overrides: { run?: (key: string) => unknown; onError?: (key: string, error: unknown) => void } = {}) => {
  const run = vi.fn(overrides.run ?? (async () => undefined));
  const throttle = createKeyedThrottle<string>({ intervalMs: INTERVAL, run, onError: overrides.onError });
  return { run, throttle };
};

describe("createKeyedThrottle — leading + trailing por chave", () => {
  it("a primeira chamada roda na hora (ocioso = latência zero), sem esperar nenhum timer", async () => {
    const { run, throttle } = setup();
    throttle.schedule("ev1");
    await Promise.resolve(); // só microtasks — nenhum timer foi avançado
    await Promise.resolve();
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith("ev1");
    expect(vi.getTimerCount()).toBe(1); // só o de limpeza da chave; nenhuma execução pendente
  });

  it("uma rajada dentro da janela vira UMA execução no fim dela", async () => {
    const { run, throttle } = setup();
    throttle.schedule("ev1"); // leading
    for (let i = 0; i < 50; i += 1) {
      await vi.advanceTimersByTimeAsync(20);
      throttle.schedule("ev1");
    }
    expect(run).toHaveBeenCalledTimes(1); // 1 s depois: só o leading

    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(run).toHaveBeenCalledTimes(2); // + 1 trailing, não 50
  });

  it("nunca roda duas vezes dentro da mesma janela", async () => {
    const { run, throttle } = setup();
    const startedAt: number[] = [];
    run.mockImplementation(async () => {
      startedAt.push(Date.now());
    });

    throttle.schedule("ev1");
    await vi.advanceTimersByTimeAsync(300);
    throttle.schedule("ev1");
    await vi.advanceTimersByTimeAsync(300);
    throttle.schedule("ev1");
    await vi.advanceTimersByTimeAsync(5 * INTERVAL);

    expect(startedAt).toHaveLength(2);
    expect(startedAt[1] - startedAt[0]).toBeGreaterThanOrEqual(INTERVAL);
  });

  it("depois de ocioso por uma janela inteira, volta a rodar na hora", async () => {
    const { run, throttle } = setup();
    throttle.schedule("ev1");
    await vi.advanceTimersByTimeAsync(INTERVAL + 10);
    throttle.schedule("ev1");
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("chaves são independentes", async () => {
    const { run, throttle } = setup();
    throttle.schedule("ev1");
    throttle.schedule("ev2");
    await vi.advanceTimersByTimeAsync(0);
    expect(run.mock.calls.map(([key]) => key).sort()).toEqual(["ev1", "ev2"]);
  });

  it("erro de uma execução vai para onError e não impede as próximas", async () => {
    const onError = vi.fn();
    const { run, throttle } = setup({
      run: async () => {
        throw new Error("mongo caiu");
      },
      onError,
    });

    throttle.schedule("ev1");
    await vi.advanceTimersByTimeAsync(0);
    expect(onError).toHaveBeenCalledWith("ev1", expect.objectContaining({ message: "mongo caiu" }));

    throttle.schedule("ev1");
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("run síncrono que lança também é capturado (nunca estoura no chamador)", async () => {
    const onError = vi.fn();
    const { throttle } = setup({
      run: () => {
        throw new Error("sync");
      },
      onError,
    });
    expect(() => throttle.schedule("ev1")).not.toThrow();
    await vi.advanceTimersByTimeAsync(0);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("cancelAll descarta a execução pendente", async () => {
    const { run, throttle } = setup();
    throttle.schedule("ev1");
    await vi.advanceTimersByTimeAsync(0);
    throttle.schedule("ev1"); // trailing pendente
    throttle.cancelAll();
    await vi.advanceTimersByTimeAsync(5 * INTERVAL);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("não deixa timers pendentes depois de ocioso (nem segura o processo)", async () => {
    const { throttle } = setup();
    throttle.schedule("ev1");
    await vi.advanceTimersByTimeAsync(3 * INTERVAL);
    expect(vi.getTimerCount()).toBe(0);
  });
});
