import { DateTime } from "luxon";
import { ReportCell, ReportValueKind } from "../documents/reportDocument.types";

const REPORT_TIMEZONE = "America/Sao_Paulo";

const scoreFormatter = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const percentFormatter = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const integerFormatter = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });

export const EMPTY_CELL_TEXT = "—";

/** Texto pt-BR de uma célula, para os formatos "de leitura" (PDF/Word). XLSX e CSV mantêm o número cru. */
export const formatReportCell = (value: ReportCell | undefined, kind: ReportValueKind = "text"): string => {
    if (value === null || value === undefined || value === "") return EMPTY_CELL_TEXT;
    if (typeof value === "boolean") return value ? "Sim" : "Não";

    if (kind === "date") {
        const parsed = DateTime.fromISO(String(value), { zone: "utc" });
        return parsed.isValid ? parsed.setZone(REPORT_TIMEZONE).toFormat("dd/LL/yyyy HH:mm") : String(value);
    }
    if (typeof value === "number") {
        if (!Number.isFinite(value)) return EMPTY_CELL_TEXT;
        if (kind === "integer") return integerFormatter.format(value);
        if (kind === "percent") return `${percentFormatter.format(value)}%`;
        if (kind === "score") return scoreFormatter.format(value);
        return String(value);
    }
    return value;
};

/** Data/hora de Brasília (cabeçalho "Gerado em"). */
export const formatReportTimestamp = (iso: string): string => formatReportCell(iso, "date");

/**
 * Fonte padrão do PDFKit (Helvetica) só codifica WinAnsi (CP1252): acentos do português passam, mas emoji e símbolos
 * (≥, →, ✓…) viram lixo. Comentários de avaliadores podem trazer qualquer coisa, então tudo que não cabe na fonte
 * é trocado antes de desenhar.
 */
const CP1252_EXTRAS = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");
const REPLACEMENTS: Record<string, string> = { "≥": ">=", "≤": "<=", "→": "->", "←": "<-", "✓": "v", "×": "x", "−": "-", " ": " ", " ": " " };

export const toWinAnsi = (text: string): string => {
    let out = "";
    for (const char of text.normalize("NFC")) {
        const code = char.codePointAt(0) ?? 0;
        if (REPLACEMENTS[char] !== undefined) out += REPLACEMENTS[char];
        else if (char === "\n" || char === "\t") out += char;
        else if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || CP1252_EXTRAS.has(char)) out += char;
        else if (code > 0xffff || (code >= 0x1f000 && code <= 0x1faff) || (code >= 0xfe00 && code <= 0xfe0f) || code === 0x200d) out += "";
        else out += "?";
    }
    return out;
};

/** Nome de aba do Excel: ≤ 31 caracteres, sem `[]:*?/\`, único dentro do arquivo. */
export const toSheetName = (raw: string, taken: Set<string>): string => {
    const base = raw.replace(/[[\]:*?/\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31) || "Aba";
    let name = base;
    let counter = 2;
    while (taken.has(name.toLowerCase())) {
        const suffix = ` (${counter++})`;
        name = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    }
    taken.add(name.toLowerCase());
    return name;
};

/** Nome de arquivo seguro para o `Content-Disposition`/download (sem acento nem separador). */
export const toSafeFileName = (title: string): string =>
    title
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/[^a-zA-Z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 80) || "relatorio";

/** Mesmo padrão que o front mostra na prévia/seletor (`DEFAULT_REPORT_PRIMARY_COLOR`): o arquivo sai com a cor que o usuário vê. */
export const DEFAULT_PRIMARY_COLOR = "#e22828";

/** `appearance.primaryColor` vem do usuário: só `#rgb`/`#rrggbb` passam; o resto cai no padrão (cor inválida derrubava o PDFKit). */
export const resolvePrimaryColor = (raw: string | null | undefined): string => {
    const value = (raw ?? "").trim();
    const match = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(value);
    if (!match) return DEFAULT_PRIMARY_COLOR;
    const hex = match[1].length === 3 ? match[1].split("").map((char) => char + char).join("") : match[1];
    return `#${hex.toLowerCase()}`;
};

const relativeLuminance = (hexColor: string): number => {
    const hex = hexColor.replace("#", "");
    const [r, g, b] = [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
    const channel = (value: number) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};

/** Preto ou branco, o que contrastar melhor com o fundo. */
export const readableTextColor = (backgroundHex: string): "#000000" | "#ffffff" => (relativeLuminance(backgroundHex) > 0.45 ? "#000000" : "#ffffff");

/** Luminância máxima de um fundo para o texto BRANCO manter contraste 4,5:1 (WCAG AA). */
const MAX_LUMINANCE_FOR_WHITE_TEXT = 1.05 / 4.5 - 0.05;

/** Fração da cor original que volta depois de escurecer (o cabeçalho continua legível, mas perto da cor da prévia). */
const RESTORE_AFTER_DARKEN = 0.35;

/** Escurece (mistura com preto) até o texto branco ficar legível: verde-limão vira verde-escuro, azul-marinho fica como está. */
export const darkenForWhiteText = (hexColor: string): string => {
    const clean = hexColor.replace("#", "");
    let color = hexColor;
    for (let step = 1; step <= 20 && relativeLuminance(color) > MAX_LUMINANCE_FOR_WHITE_TEXT; step += 1) {
        const mixed = [0, 2, 4].map((offset) =>
            Math.round(parseInt(clean.slice(offset, offset + 2), 16) * (1 - step * 0.05))
                .toString(16)
                .padStart(2, "0"),
        );
        color = `#${mixed.join("")}`;
    }
    if (color === hexColor) return color;
    // Escurecer demais foge da cor da prévia: devolve parte da cor original (35%) ao resultado.
    const darkened = color.replace("#", "");
    const lifted = [0, 2, 4].map((offset) => {
        const dark = parseInt(darkened.slice(offset, offset + 2), 16);
        const original = parseInt(clean.slice(offset, offset + 2), 16);
        return Math.round(dark + (original - dark) * RESTORE_AFTER_DARKEN)
            .toString(16)
            .padStart(2, "0");
    });
    return `#${lifted.join("")}`;
};

/** Cor do relatório (faixa, cabeçalho de tabela, total): a do evento, escurecida o bastante para o texto branco. */
export const resolveReportColor = (raw: string | null | undefined): string => darkenForWhiteText(resolvePrimaryColor(raw));

/** Mistura a cor com branco (`ratio` 0–1 de branco) — faixas zebradas e destaques derivados da cor primária. */
export const tintColor = (hex: string, ratio: number): string => {
    const clean = hex.replace("#", "");
    const mixed = [0, 2, 4].map((offset) => {
        const channel = parseInt(clean.slice(offset, offset + 2), 16);
        return Math.round(channel + (255 - channel) * ratio)
            .toString(16)
            .padStart(2, "0");
    });
    return `#${mixed.join("")}`;
};

/**
 * Caracteres de controle (exceto tab/quebra de linha) não existem em XML 1.0: um único `\u0000` num comentário de
 * avaliador deixa o .docx/.xlsx "corrompido" ao abrir. Removidos de todo texto que entra nesses formatos.
 */
// eslint-disable-next-line no-control-regex
const XML_INVALID_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

/** Limite de uma célula do Excel é 32.767 caracteres; acima disso o arquivo abre corrompido. */
const MAX_TEXT_CHARS = 32000;

export const stripControlChars = (text: string): string => {
    const clean = text.replace(XML_INVALID_CHARS, "");
    return clean.length > MAX_TEXT_CHARS ? `${clean.slice(0, MAX_TEXT_CHARS)}… (texto cortado)` : clean;
};

/** Nome do arquivo baixado: título do relatório (sem acento/separador) + extensão do formato. */
export const buildReportDownloadName = (title: string, format: string): string => `${toSafeFileName(title)}.${format}`;
