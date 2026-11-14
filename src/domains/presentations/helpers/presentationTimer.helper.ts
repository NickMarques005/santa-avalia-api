import type { IPresentationProjectTimer } from "@app-types/models/presentation.model.types";

/**
 * O que o cliente recebe do cronômetro de um projeto. `elapsedMs` já vem calculado no instante da resposta — o
 * cliente soma o tempo desde que recebeu (enquanto `running`), sem depender do relógio do servidor. Função PURA.
 */
export interface PresentationTimerView {
  running: boolean;
  elapsedMs: number;
  updatedBy: string | null;
  updatedAt: string | null;
}

export const toPresentationTimerView = (
  timer: IPresentationProjectTimer | null | undefined,
  now: Date = new Date(),
): PresentationTimerView | null => {
  if (!timer) return null;
  const runningSince = timer.runningSince ? new Date(timer.runningSince) : null;
  const elapsedMs = (timer.accumulatedMs ?? 0) + (runningSince ? Math.max(0, now.getTime() - runningSince.getTime()) : 0);
  return {
    running: !!runningSince,
    elapsedMs,
    updatedBy: timer.updatedByName ?? null,
    updatedAt: timer.updatedAt ? new Date(timer.updatedAt).toISOString() : null,
  };
};
