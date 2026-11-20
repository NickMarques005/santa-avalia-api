const SUFFIX = /\s\((\d+)\)$/;

/** "X (2)" → "X": a raiz que a busca dos títulos existentes usa como prefixo. */
export const reportTitleRoot = (title: string): string => title.replace(SUFFIX, "");

/**
 * Garante que o título não repita um já existente: "X" → "X (2)" → "X (3)"…
 * Se o usuário já digitou "X (2)", a numeração continua a partir da raiz "X".
 */
export const resolveUniqueReportTitle = (requested: string, existingTitles: string[]): string => {
    const taken = new Set(existingTitles);
    if (!taken.has(requested)) return requested;

    const root = reportTitleRoot(requested);
    let max = 1;
    for (const title of existingTitles) {
        if (title === root) continue;
        if (!title.startsWith(root)) continue;
        const rest = title.slice(root.length);
        const match = /^ \((\d+)\)$/.exec(rest);
        if (match) max = Math.max(max, Number(match[1]));
    }
    return `${root} (${max + 1})`;
};
