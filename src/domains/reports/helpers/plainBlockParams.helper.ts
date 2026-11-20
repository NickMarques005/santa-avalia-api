/**
 * `blockParams` do agendamento HIDRATADO (`findOnEventCompleteSchedules().exec()`, sem `.lean()`) é um `Map` — o resolvedor de
 * blocos lê `params[chave]`, que num `Map` é sempre `undefined` (o "Top N" agendado voltava ao padrão 5). Vira objeto puro.
 */
export const plainBlockParams = (raw: unknown): Record<string, number> | undefined => {
    if (!raw) return undefined;
    const entries = raw instanceof Map ? Array.from(raw.entries()) : Object.entries(raw as Record<string, unknown>);
    const params: Record<string, number> = {};
    for (const [key, value] of entries) if (typeof value === "number") params[key] = value;
    return params;
};
