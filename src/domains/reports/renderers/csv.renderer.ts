import { ReportCell, ReportContent, ReportPart, ReportValueKind, isChartPart } from "../documents/reportDocument.types";
import { formatReportCell, formatReportTimestamp } from "../helpers/reportFormat.helper";

/**
 * CSV no padrão da exportação de listas do app (front `shared/lib/export/drivers/csvDriver.ts`): ponto e vírgula como
 * separador, UTF-8 com BOM e CRLF. Com vírgula o Excel pt-BR NÃO separa as colunas (tudo cai na coluna A), porque a
 * vírgula é o separador decimal da região — pelo mesmo motivo os números saem com vírgula decimal, senão "5.6" vira data
 * ou texto. Continuam números de verdade (dá para somar/filtrar); só a formatação (%, data) é dos outros formatos.
 */
export const CSV_DELIMITER = ";";

/**
 * Texto que começa com `= + - @` ganha um apóstrofo: comentários dos avaliadores são conteúdo de terceiros e o Excel
 * executaria isso como fórmula ao abrir o arquivo.
 */
const FORMULA_TRIGGER = /^[=+\-@\t\r]/;
const NEEDS_QUOTING = new RegExp(`["${CSV_DELIMITER}\\r\\n]`);

export const csvCell = (value: ReportCell | undefined, kind?: ReportValueKind): string => {
    if (value === null || value === undefined) return "";
    if (typeof value === "number") {
        if (!Number.isFinite(value)) return "";
        // `toFixed` limpa o ruído de ponto flutuante (5.6000000001); o resto é vírgula decimal.
        return String(Number(value.toFixed(4))).replace(".", ",");
    }
    if (typeof value === "boolean") return value ? "sim" : "não";

    const raw = kind === "date" ? formatReportCell(value, "date") : value;
    const text = FORMULA_TRIGGER.test(raw) ? `'${raw}` : raw;
    return NEEDS_QUOTING.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const line = (cells: Array<{ value: ReportCell | undefined; kind?: ReportValueKind }>): string =>
    cells.map((cell) => csvCell(cell.value, cell.kind)).join(CSV_DELIMITER);

const textLine = (...cells: string[]): string => line(cells.map((value) => ({ value })));

const partLines = (part: ReportPart): string[] => {
    switch (part.type) {
        case "heading":
            return [textLine(part.text)];
        case "keyValue":
            return [textLine("Campo", "Valor"), ...part.entries.map((entry) => line([{ value: entry.label }, { value: entry.value, kind: entry.kind }]))];
        case "table":
            return [
                textLine(...part.columns.map((column) => column.label)),
                ...part.rows.map((row) => line(part.columns.map((column) => ({ value: row[column.key] ?? null, kind: column.kind })))),
            ];
        case "paragraphs":
            return part.items.map((item) => textLine(item));
        case "note":
            return [textLine(part.text)];
        default:
            // Gráficos não existem em CSV (RDN §3) — `resolveReportBlocks` já tira os blocos `chart`; isto cobre o resto.
            return [];
    }
};

/** UTF-8 com BOM: sem ele o Excel (pt-BR) abre acentos quebrados. Linhas com `\r\n`, o fim de linha que o Excel espera. */
export const renderCsv = (content: ReportContent): Buffer => {
    const out: string[] = [];
    out.push(textLine(content.title));
    out.push(textLine([content.subtitle, `Gerado em ${formatReportTimestamp(content.generatedAt)}`].filter(Boolean).join(" · ")));

    for (const section of content.sections) {
        const parts = section.parts.filter((part) => !isChartPart(part));
        if (parts.length === 0) continue;
        out.push("");
        out.push(textLine(section.title.toUpperCase()));
        parts.forEach((part, index) => {
            if (index > 0 && parts[index - 1].type !== "heading") out.push("");
            out.push(...partLines(part));
        });
    }

    return Buffer.concat([Buffer.from("﻿", "utf-8"), Buffer.from(out.join("\r\n"), "utf-8")]);
};
