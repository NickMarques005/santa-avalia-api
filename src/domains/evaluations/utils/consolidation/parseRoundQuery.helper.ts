export type ParsedRoundQuery = { ok: true; round: number | undefined } | { ok: false };

/** `?round=` — ausente/vazio = "o round efetivo"; presente tem de ser inteiro positivo (nada de `1.5`, `0`, `abc`, lista). */
export const parseRoundQuery = (value: unknown): ParsedRoundQuery => {
    if (value === undefined || value === "") return { ok: true, round: undefined };
    if (typeof value !== "string" || !/^\d+$/.test(value.trim())) return { ok: false };
    const round = Number(value);
    return Number.isSafeInteger(round) && round >= 1 ? { ok: true, round } : { ok: false };
};
