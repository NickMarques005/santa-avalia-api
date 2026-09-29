import { EventPeriod } from "@app-types/features/period/period.types";

/**
 * Remove chaves com valor null de um objeto de meta (title/description/
 * location etc). O Zod de entrada já converte null -> undefined antes de
 * persistir, mas documentos gravados antes dessa normalização (ou editados
 * fora do fluxo da API) ainda podem ter null no banco — isso garante que a
 * API nunca devolve null pra esses campos, só string presente ou ausente.
 */
function stripNullMeta<T extends object>(meta: T): T {
  const out: any = { ...meta };
  for (const key of Object.keys(out)) {
    if (out[key] === null) delete out[key];
  }
  return out;
}

/** Normaliza period (e o meta de cada slot) pra saída da API. */
export function normalizePeriodOutput(
  period: EventPeriod | null | undefined,
): EventPeriod | null | undefined {
  if (!period) return period;

  return {
    ...period,
    meta: period.meta ? stripNullMeta(period.meta) : period.meta,
    slots: period.slots?.map((slot) =>
      slot.meta ? { ...slot, meta: stripNullMeta(slot.meta) } : slot,
    ),
  };
}

export default normalizePeriodOutput;
