import ExcelJS from "exceljs";
import { ReportCell, ReportColumn, ReportContent, ReportPart, ReportRow, ReportSection, ReportValueKind } from "../documents/reportDocument.types";
import { formatReportCell, formatReportTimestamp, readableTextColor, resolveReportColor, stripControlChars, tintColor, toSheetName } from "../helpers/reportFormat.helper";
import { REPORT_TABLE_THEMES, ReportTableThemeId } from "../constants/reportTableThemes.constants";

/**
 * ExcelJS — única lib ativamente mantida com estilo na escrita (SheetJS/`xlsx` free está congelado desde 2022). Uma aba
 * por seção, com os números como NÚMEROS de verdade (o professor filtra, soma e faz fórmula em cima). Mesmo padrão da
 * exportação de listas do app (`shared/lib/export/drivers/xlsxDriver.ts`): título e linha de metadados no topo, tabela
 * com cabeçalho na cor do tema, zebra, bordas, cabeçalho congelado e largura de coluna que acompanha o conteúdo.
 * ExcelJS não escreve gráfico nativo: os gráficos viram tabela + barra de dados (formatação condicional) — D7.7. Para
 * volumes muito grandes, `ExcelJS.stream.xlsx.WorkbookWriter` mantém a memória baixa; no tamanho de dado atual não é preciso.
 */

const argb = (hex: string): string => `FF${hex.replace("#", "").toUpperCase()}`;

const NUMBER_FORMAT: Partial<Record<ReportValueKind, string>> = {
    integer: "0",
    score: "0.00",
    percent: '0.0"%"',
};

/** Largura (em caracteres) de coluna: abaixo do mínimo o cabeçalho some; acima do máximo o texto quebra de linha. */
const MIN_COLUMN_WIDTH = 11;
const MAX_COLUMN_WIDTH = 60;
/** Fonte de dados/cabeçalho — a mesma da exportação de listas (10 / 10,5 pt). */
const DATA_FONT: Partial<ExcelJS.Font> = { size: 10, color: { argb: "FF1F2937" } };
/** Aba sem tabela (só aviso/texto): largura-padrão para o texto não ficar espremido na coluna A. */
const TEXT_ONLY_COLUMNS = 8;
const TEXT_ONLY_WIDTH = 14;
const KEY_VALUE_COLUMNS: ReportColumn[] = [
    { key: "label", label: "Informação" },
    { key: "value", label: "Valor" },
];

/** Texto no formato de leitura para `date`; número cru nos demais — a célula numérica guarda o formato, não o texto. */
const cellValue = (value: unknown, kind: ReportValueKind | undefined): ExcelJS.CellValue => {
    if (value === null || value === undefined || value === "") return null;
    if (kind === "date") return formatReportCell(value as string, "date");
    if (typeof value === "string") return stripControlChars(value);
    if (typeof value === "number" || typeof value === "boolean") return value;
    return String(value);
};

interface TablePalette {
    /** Cabeçalho da tabela e destaques (título da aba, barra de dados). */
    primary: string;
    headerText: string;
    zebra: string;
    border: string;
}

/** Tabela já normalizada: é o que o XLSX escreve, venha de `table`, `keyValue` ou de um gráfico. */
interface SheetTable {
    title?: string;
    columns: ReportColumn[];
    rows: ReportRow[];
    /** Tipo da célula quando varia por linha (`keyValue`: nota, data, texto); senão vale o da coluna. */
    rowKinds?: (ReportValueKind | undefined)[];
    highlight: Set<number>;
    total: Set<number>;
    labelColumn?: boolean;
    /** Coluna (1-based) que ganha barra de dados, com o valor que enche a barra. */
    dataBar?: { column: number; max: number };
}

type TextPart = Extract<ReportPart, { type: "heading" | "paragraphs" | "note" }>;
type SheetBlock = { kind: "table"; table: SheetTable } | { kind: "text"; part: TextPart };

const noMarks = { highlight: new Set<number>(), total: new Set<number>() };

const toBlock = (part: ReportPart): SheetBlock | null => {
    switch (part.type) {
        case "table":
            return {
                kind: "table",
                table: { columns: part.columns, rows: part.rows, highlight: new Set(part.highlightRows ?? []), total: new Set(part.totalRows ?? []) },
            };
        case "keyValue":
            return {
                kind: "table",
                table: {
                    columns: KEY_VALUE_COLUMNS,
                    rows: part.entries.map((entry) => ({ label: entry.label, value: entry.value })),
                    rowKinds: part.entries.map((entry) => entry.kind),
                    labelColumn: true,
                    ...noMarks,
                },
            };
        case "barChart":
            return {
                kind: "table",
                table: {
                    title: part.title,
                    columns: [
                        { key: "label", label: "Item" },
                        { key: "value", label: "Valor", kind: part.valueKind, align: "right" },
                        { key: "bar", label: "Barra" },
                    ],
                    rows: part.items.map((item) => ({ label: item.label, value: item.value, bar: item.value })),
                    dataBar: { column: 3, max: Math.max(1, ...part.items.map((item) => item.max)) },
                    ...noMarks,
                },
            };
        case "columnChart":
            return {
                kind: "table",
                table: {
                    title: part.title,
                    columns: [
                        { key: "label", label: part.xLabel },
                        { key: "value", label: part.yLabel, kind: "integer", align: "right" },
                        { key: "bar", label: "Barra" },
                    ],
                    rows: part.bins.map((bin) => ({ label: bin.label, value: bin.value, bar: bin.value })),
                    dataBar: { column: 3, max: Math.max(1, ...part.bins.map((bin) => bin.value)) },
                    ...noMarks,
                },
            };
        case "scatterChart":
            return {
                kind: "table",
                table: {
                    title: part.title,
                    columns: [
                        { key: "label", label: "Projeto" },
                        { key: "x", label: part.xLabel, kind: "integer", align: "right" },
                        { key: "y", label: part.yLabel, kind: "score", align: "right" },
                    ],
                    rows: part.points.map((point) => ({ label: point.label, x: point.x, y: point.y })),
                    ...noMarks,
                },
            };
        default:
            return { kind: "text", part };
    }
};

const kindOf = (table: SheetTable, column: ReportColumn, rowIndex: number): ReportValueKind | undefined =>
    table.rowKinds && column.key === "value" ? table.rowKinds[rowIndex] : column.kind;

/** Tema escolhido (paleta da exportação de listas) ou, sem tema, a cor principal do relatório/evento. */
const resolvePalette = (primaryColor?: string | null, tableTheme?: string | null): TablePalette => {
    const theme = tableTheme ? REPORT_TABLE_THEMES[tableTheme as ReportTableThemeId] : undefined;
    if (theme) {
        return { primary: `#${theme.headerBg}`, headerText: `#${theme.headerText}`, zebra: `#${theme.rowAltBg}`, border: `#${theme.borderColor}` };
    }
    const primary = resolveReportColor(primaryColor);
    return { primary, headerText: readableTextColor(primary), zebra: tintColor(primary, 0.92), border: tintColor(primary, 0.78) };
};

const border = (color: string): Partial<ExcelJS.Borders> => {
    const side = { style: "thin" as const, color: { argb: argb(color) } };
    return { top: side, bottom: side, left: side, right: side };
};

const solid = (hex: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb: argb(hex) } });

/** Maior linha de texto da célula (quebras explícitas contam por linha). */
const longestLine = (text: string): number => Math.max(...text.split("\n").map((line) => line.length));

/**
 * Largura de cada coluna da aba: a maior entre as tabelas empilhadas nela (cabeçalho + conteúdo), limitada a
 * [MIN, MAX]. Textos mais longos que o máximo quebram dentro da célula em vez de esticar a planilha.
 */
const sheetColumnWidths = (tables: SheetTable[]): number[] => {
    const widths: number[] = [];
    for (const table of tables) {
        table.columns.forEach((column, index) => {
            let width = column.label.length + 3;
            table.rows.forEach((row, rowIndex) => {
                const text = formatReportCell(row[column.key] as ReportCell, kindOf(table, column, rowIndex));
                width = Math.max(width, longestLine(text) + 2);
            });
            widths[index] = Math.max(widths[index] ?? 0, width);
        });
    }
    return widths.map((width) => Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.ceil(width))));
};

interface SheetCtx extends TablePalette {
    sheet: ExcelJS.Worksheet;
    row: number;
    /** Quantas colunas a aba usa — notas e parágrafos se mesclam por todas elas. */
    span: number;
    widthChars: number;
}

const writeTable = (ctx: SheetCtx, table: SheetTable): { header: number; first: number; last: number } => {
    const { sheet } = ctx;
    if (table.title) {
        sheet.getCell(ctx.row, 1).value = stripControlChars(table.title);
        sheet.getCell(ctx.row, 1).font = { bold: true };
        ctx.row += 1;
    }

    const header = ctx.row;
    table.columns.forEach((column, index) => {
        const cell = sheet.getCell(ctx.row, index + 1);
        cell.value = column.label;
        cell.fill = solid(ctx.primary);
        cell.font = { bold: true, size: 10.5, color: { argb: argb(ctx.headerText) } };
        cell.alignment = { vertical: "middle", wrapText: true, horizontal: column.align === "right" ? "right" : column.align === "center" ? "center" : "left" };
        cell.border = border(ctx.border);
    });
    sheet.getRow(ctx.row).height = 24;
    ctx.row += 1;

    const first = ctx.row;
    table.rows.forEach((row, rowIndex) => {
        const isTotal = table.total.has(rowIndex);
        const isHighlight = table.highlight.has(rowIndex);
        table.columns.forEach((column, index) => {
            const cell = sheet.getCell(ctx.row, index + 1);
            const kind = kindOf(table, column, rowIndex);
            cell.value = cellValue(row[column.key], kind);
            const numberFormat = kind ? NUMBER_FORMAT[kind] : undefined;
            if (numberFormat && typeof cell.value === "number") cell.numFmt = numberFormat;
            cell.font = DATA_FONT;
            cell.alignment = {
                vertical: "top",
                wrapText: true,
                horizontal: column.align === "right" ? "right" : column.align === "center" ? "center" : "left",
            };
            cell.border = border(ctx.border);
            if (isTotal) {
                cell.font = { ...DATA_FONT, bold: true, color: { argb: argb(ctx.headerText) } };
                cell.fill = solid(ctx.primary);
            } else if (isHighlight) {
                cell.font = { ...DATA_FONT, bold: true };
                cell.fill = solid(tintColor(ctx.primary, 0.78));
            } else if (table.labelColumn && index === 0) {
                cell.font = { ...DATA_FONT, bold: true };
                cell.fill = solid(ctx.zebra);
            } else if (rowIndex % 2 === 1) {
                cell.fill = solid(ctx.zebra);
            }
        });
        ctx.row += 1;
    });

    const last = ctx.row - 1;
    if (table.dataBar && last >= first) {
        const letter = sheet.getColumn(table.dataBar.column).letter;
        sheet.addConditionalFormatting({
            ref: `${letter}${first}:${letter}${last}`,
            rules: [
                {
                    type: "dataBar",
                    priority: 1,
                    gradient: false,
                    cfvo: [
                        { type: "num", value: 0 },
                        { type: "num", value: table.dataBar.max },
                    ],
                    color: { argb: argb(ctx.primary) },
                } as unknown as ExcelJS.ConditionalFormattingRule,
            ],
        });
    }
    return { header, first, last };
};

const writeMergedText = (ctx: SheetCtx, text: string, font: Partial<ExcelJS.Font>): void => {
    const cell = ctx.sheet.getCell(ctx.row, 1);
    cell.value = stripControlChars(text);
    cell.font = { size: 10, ...font };
    cell.alignment = { wrapText: true, vertical: "top" };
    if (ctx.span > 1) ctx.sheet.mergeCells(ctx.row, 1, ctx.row, ctx.span);
    // Célula mesclada não se autoajusta: a altura sai da estimativa de linhas.
    const lines = text.split("\n").reduce((total, line) => total + Math.max(1, Math.ceil(line.length / Math.max(20, ctx.widthChars))), 0);
    ctx.sheet.getRow(ctx.row).height = Math.max(15, lines * 15);
    ctx.row += 1;
};

const writeText = (ctx: SheetCtx, part: TextPart): void => {
    if (part.type === "heading") {
        const cell = ctx.sheet.getCell(ctx.row, 1);
        cell.value = stripControlChars(part.text);
        cell.font = { bold: true, size: 12 };
        ctx.row += 1;
    } else if (part.type === "paragraphs") {
        for (const item of part.items) writeMergedText(ctx, item, {});
    } else {
        writeMergedText(ctx, part.text, { italic: true, color: { argb: part.tone === "muted" ? "FF6B7280" : "FF374151" } });
    }
};

const metaLine = (content: ReportContent): string => [content.title, content.subtitle, `Gerado em ${formatReportTimestamp(content.generatedAt)}`].filter(Boolean).join(" — ");

const writeSection = (workbook: ExcelJS.Workbook, content: ReportContent, section: ReportSection, taken: Set<string>, base: TablePalette): void => {
    const sheet = workbook.addWorksheet(toSheetName(section.sheetName ?? section.title, taken));
    sheet.views = [{ showGridLines: false }];

    const blocks = section.parts.map(toBlock).filter((block): block is SheetBlock => block !== null);
    const tables = blocks.flatMap((block) => (block.kind === "table" ? [block.table] : []));
    const widths = tables.length > 0 ? sheetColumnWidths(tables) : Array.from({ length: TEXT_ONLY_COLUMNS }, () => TEXT_ONLY_WIDTH);
    sheet.columns = widths.map((width) => ({ width }));

    const ctx: SheetCtx = { ...base, sheet, row: 1, span: Math.max(widths.length, 1), widthChars: widths.reduce((total, width) => total + width, 0) };

    const title = sheet.getCell(1, 1);
    title.value = stripControlChars(section.title);
    title.font = { bold: true, size: 14, color: { argb: argb(base.primary) } };
    const meta = sheet.getCell(2, 1);
    meta.value = stripControlChars(metaLine(content));
    meta.font = { italic: true, size: 9, color: { argb: "FF7D828B" } };
    ctx.row = 4;

    blocks.forEach((block, index) => {
        const previous = blocks[index - 1];
        if (previous && !(previous.kind === "text" && previous.part.type === "heading")) ctx.row += 1;
        if (block.kind === "text") {
            writeText(ctx, block.part);
            return;
        }
        const written = writeTable(ctx, block.table);
        // Cabeçalho congelado e filtro só quando a tabela é o conteúdo da aba (várias tabelas empilhadas não combinam com isso).
        if (tables.length === 1 && !block.table.labelColumn) {
            sheet.views = [{ showGridLines: false, state: "frozen", ySplit: written.header }];
            if (written.last > written.first) sheet.autoFilter = { from: { row: written.header, column: 1 }, to: { row: written.header, column: block.table.columns.length } };
        }
    });
};

export const renderXlsx = async (content: ReportContent, primaryColor?: string | null, tableTheme?: string | null): Promise<Buffer> => {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Santa Avalia";
    workbook.title = content.title;
    workbook.created = new Date(content.generatedAt);

    const base = resolvePalette(primaryColor, tableTheme);
    const taken = new Set<string>();
    for (const section of content.sections) writeSection(workbook, content, section, taken, base);

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer);
};
