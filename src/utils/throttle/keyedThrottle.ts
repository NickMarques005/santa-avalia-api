/**
 * Throttle por chave com "leading + trailing": a primeira chamada de uma chave roda NA HORA (baixa latência quando
 * está ocioso) e, durante a janela de `intervalMs`, as demais viram UMA execução ao fim dela — nunca mais de uma
 * execução por janela por chave, mas a última mudança sempre é refletida. Em memória do processo: serve para
 * coalescer emissões de snapshot idempotente (cada instância da API tem a sua; duplicar entre instâncias é inofensivo).
 * Timers são `unref()` — não seguram o processo no shutdown.
 */
export interface KeyedThrottleOptions<K> {
  intervalMs: number;
  run: (key: K) => Promise<unknown> | unknown;
  onError?: (key: K, error: unknown) => void;
  now?: () => number;
}

export interface KeyedThrottle<K> {
  schedule: (key: K) => void;
  /** Cancela as execuções pendentes (shutdown/testes). */
  cancelAll: () => void;
}

interface KeyState {
  lastRunAt: number;
  timer: NodeJS.Timeout | null;
}

export const createKeyedThrottle = <K = string>({ intervalMs, run, onError, now = Date.now }: KeyedThrottleOptions<K>): KeyedThrottle<K> => {
  const states = new Map<K, KeyState>();

  const execute = (key: K, state: KeyState) => {
    state.timer = null;
    state.lastRunAt = now();

    // Chave ociosa não fica na memória para sempre.
    const cleanup = setTimeout(() => {
      const current = states.get(key);
      if (current && !current.timer && now() - current.lastRunAt >= intervalMs) states.delete(key);
    }, intervalMs);
    cleanup.unref?.();

    Promise.resolve()
      .then(() => run(key))
      .catch((error) => onError?.(key, error));
  };

  const schedule = (key: K) => {
    let state = states.get(key);
    if (!state) {
      state = { lastRunAt: Number.NEGATIVE_INFINITY, timer: null };
      states.set(key, state);
    }
    if (state.timer) return; // já há uma execução ao fim da janela — esta chamada é coalescida

    const wait = state.lastRunAt + intervalMs - now();
    if (wait <= 0) {
      execute(key, state);
      return;
    }
    const target = state;
    target.timer = setTimeout(() => execute(key, target), wait);
    target.timer.unref?.();
  };

  const cancelAll = () => {
    for (const state of states.values()) {
      if (state.timer) clearTimeout(state.timer);
      state.timer = null;
    }
    states.clear();
  };

  return { schedule, cancelAll };
};
