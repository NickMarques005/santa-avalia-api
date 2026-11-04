import {
    AlignmentType,
    BorderStyle,
    Document,
    Footer,
    HeadingLevel,
    ImageRun,
    PageNumber,
    PageOrientation,
    Packer,
    Paragraph,
    ShadingType,
    Table,
    TableLayoutType,
    TableCell,
    TableRow,
    TextRun,
    VerticalAlign,
    WidthType,
} from "docx";
import { ReportColumn, ReportContent, ReportLogo, ReportPart, ReportRow, ReportSection } from "../documents/reportDocument.types";
import {
    formatReportCell,
    formatReportTimestamp,
    readableTextColor,
    resolveReportColor,
    stripControlChars,
    tintColor,
} from "../helpers/reportFormat.helper";
import { allocateColumnWidths, measureColumns, needsLandscape, splitTableColumns } from "../helpers/reportColumnLayout.helper";

/**
 * Word (.docx) com a lib `docx` — mesma `ReportContent` dos outros formatos (D7.8). A página é A4 retrato com margens de
 * 2 cm (17 cm úteis) — paisagem (25,7 cm) quando alguma tabela tem muitas colunas; gráficos viram tabela com barra de blocos (`█`), já que não há rasterizador para embutir imagem (D7.7).
 */

const PORTRAIT_WIDTH_DXA = 9638; // 17 cm em twips (A4 retrato, margens de 2 cm)
const LANDSCAPE_WIDTH_DXA = 14570; // 25,7 cm
const CHAR_WIDTH_DXA = 90; // largura média de um caractere a 8,5 pt (Calibri), com folga
const CELL_PADDING_DXA = 180;
const BODY_SIZE = 19; // meio-ponto → 9,5 pt
const TABLE_SIZE = 17; // 8,5 pt
const BAR_CELLS = 24;

const hex = (color: string): string => color.replace("#", "").toUpperCase();

const runs = (text: string, options: { bold?: boolean; italics?: boolean; color?: string; size?: number } = {}): TextRun[] =>
    stripControlChars(text)
        .split("\n")
        .map((line, index) => new TextRun({ text: line, break: index > 0 ? 1 : undefined, bold: options.bold, italics: options.italics, color: options.color, size: options.size }));

interface Palette {
    /** Largura útil da página em twips (muda com a orientação). */
    width: number;
    primary: string;
    headerText: string;
    zebra: string;
    highlight: string;
}

const NO_BORDER = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" } as const;
const ROW_BORDER = { style: BorderStyle.SINGLE, size: 4, color: "E5E7EB" } as const;

const cell = (
    text: string,
    widthDxa: number,
    options: { bold?: boolean; color?: string; fill?: string; align?: "left" | "right" | "center"; size?: number; italics?: boolean } = {},
): TableCell =>
    new TableCell({
        width: { size: widthDxa, type: WidthType.DXA },
        verticalAlign: VerticalAlign.TOP,
        shading: options.fill ? { type: ShadingType.CLEAR, fill: options.fill, color: "auto" } : undefined,
        margins: { top: 50, bottom: 50, left: 80, right: 80 },
        borders: { top: NO_BORDER, left: NO_BORDER, right: NO_BORDER, bottom: ROW_BORDER },
        children: [
            new Paragraph({
                alignment: options.align === "right" ? AlignmentType.RIGHT : options.align === "center" ? AlignmentType.CENTER : AlignmentType.LEFT,
                children: runs(text, { bold: options.bold, color: options.color, size: options.size ?? TABLE_SIZE, italics: options.italics }),
            }),
        ],
    });

/** Arredonda as larguras para twips inteiros e joga a sobra na última coluna (a soma tem que bater com a tabela). */
const toDxa = (widths: number[], total: number): number[] => {
    const rounded = widths.map(Math.floor);
    rounded[rounded.length - 1] += total - rounded.reduce((sum, width) => sum + width, 0);
    return rounded;
};

const distributeDxa = (palette: Palette, weights: number[]): number[] => {
    const sum = weights.reduce((total, weight) => total + weight, 0) || 1;
    return toDxa(weights.map((weight) => (palette.width * weight) / sum), palette.width);
};

const measureDxa = (text: string, bold: boolean): number => Math.ceil(text.length * CHAR_WIDTH_DXA * (bold ? 1.1 : 1)) + CELL_PADDING_DXA;

const tableOf = (palette: Palette, rows: TableRow[], widths: number[]): Table =>
    new Table({
        width: { size: palette.width, type: WidthType.DXA },
        columnWidths: widths,
        layout: TableLayoutType.FIXED,
        rows,
    });

const spacer = (): Paragraph => new Paragraph({ spacing: { after: 120 }, children: [] });

const dataTable = (palette: Palette, columns: ReportColumn[], rows: ReportRow[], highlight: Set<number>, total: Set<number> = new Set()): Table => {
    const widths = toDxa(allocateColumnWidths(measureColumns(columns, rows, measureDxa), palette.width), palette.width);
    const header = new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: columns.map((column, index) => cell(column.label, widths[index], { bold: true, color: hex(palette.headerText), fill: hex(palette.primary), align: column.align })),
    });
    const body = rows.map(
        (row, rowIndex) =>
            new TableRow({
                cantSplit: true,
                children: columns.map((column, index) =>
                    cell(formatReportCell(row[column.key] as never, column.kind), widths[index], {
                        align: column.align,
                        bold: highlight.has(rowIndex) || total.has(rowIndex),
                        color: total.has(rowIndex) ? hex(palette.headerText) : undefined,
                        fill: total.has(rowIndex) ? hex(palette.primary) : highlight.has(rowIndex) ? hex(palette.highlight) : rowIndex % 2 === 1 ? hex(palette.zebra) : undefined,
                    }),
                ),
            }),
    );
    return tableOf(palette, [header, ...body], widths);
};

const barText = (ratio: number): string => "█".repeat(Math.round(Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0)) * BAR_CELLS));

const barTable = (palette: Palette, header: [string, string], items: { label: string; display: string; ratio: number }[]): Table => {
    const widths = distributeDxa(palette, [3, 1, 4]);
    const head = new TableRow({
        tableHeader: true,
        children: [header[0], header[1], ""].map((label, index) => cell(label, widths[index], { bold: true, color: hex(palette.headerText), fill: hex(palette.primary), align: index === 1 ? "right" : "left" })),
    });
    const body = items.map(
        (item) =>
            new TableRow({
                cantSplit: true,
                children: [
                    cell(item.label, widths[0]),
                    cell(item.display, widths[1], { align: "right" }),
                    cell(barText(item.ratio), widths[2], { color: hex(palette.primary), size: 15 }),
                ],
            }),
    );
    return tableOf(palette, [head, ...body], widths);
};

const partBlocks = (palette: Palette, part: ReportPart): (Paragraph | Table)[] => {
    switch (part.type) {
        case "heading":
            return [new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 160, after: 80 }, keepNext: true, children: runs(part.text, { bold: true, size: 22 }) })];
        case "keyValue": {
            const widths = distributeDxa(palette, [2, 3]);
            const rows = part.entries.map(
                (entry, index) =>
                    new TableRow({
                        cantSplit: true,
                        children: [
                            cell(entry.label, widths[0], { bold: true, color: "6B7280", fill: index % 2 === 0 ? hex(palette.zebra) : undefined, size: 18 }),
                            cell(formatReportCell(entry.value, entry.kind), widths[1], { fill: index % 2 === 0 ? hex(palette.zebra) : undefined, size: 18 }),
                        ],
                    }),
            );
            return [tableOf(palette, rows, widths), spacer()];
        }
        case "table":
            return splitTableColumns(part.columns).flatMap((columns) => [dataTable(palette, columns, part.rows, new Set(part.highlightRows ?? []), new Set(part.totalRows ?? [])), spacer()]);
        case "paragraphs":
            return part.items.map((item) => new Paragraph({ spacing: { after: 100 }, children: runs(item, { size: BODY_SIZE }) }));
        case "note":
            return [new Paragraph({ spacing: { after: 120 }, children: runs(part.text, { italics: true, color: part.tone === "muted" ? "6B7280" : "374151", size: 17 }) })];
        case "barChart":
            return [
                ...(part.title ? [new Paragraph({ keepNext: true, spacing: { after: 60 }, children: runs(part.title, { bold: true, size: 20 }) })] : []),
                barTable(
                    palette,
                    ["Item", "Valor"],
                    part.items.map((item) => ({ label: item.label, display: formatReportCell(item.value, part.valueKind), ratio: item.max > 0 ? item.value / item.max : 0 })),
                ),
                spacer(),
            ];
        case "columnChart": {
            const max = Math.max(1, ...part.bins.map((bin) => bin.value));
            return [
                ...(part.title ? [new Paragraph({ keepNext: true, spacing: { after: 60 }, children: runs(part.title, { bold: true, size: 20 }) })] : []),
                barTable(
                    palette,
                    [part.xLabel, part.yLabel],
                    part.bins.map((bin) => ({ label: bin.label, display: String(bin.value), ratio: bin.value / max })),
                ),
                spacer(),
            ];
        }
        case "scatterChart":
            return [
                ...(part.title ? [new Paragraph({ keepNext: true, spacing: { after: 60 }, children: runs(part.title, { bold: true, size: 20 }) })] : []),
                dataTable(
                    palette,
                    [
                        { key: "label", label: "Projeto", weight: 4 },
                        { key: "x", label: part.xLabel, kind: "integer", align: "right" },
                        { key: "y", label: part.yLabel, kind: "score", align: "right" },
                    ],
                    part.points.map((point) => ({ label: point.label, x: point.x, y: point.y })),
                    new Set(),
                ),
                spacer(),
            ];
    }
};

const sectionBlocks = (palette: Palette, section: ReportSection): (Paragraph | Table)[] => [
    new Paragraph({
        heading: HeadingLevel.HEADING_1,
        keepNext: true,
        spacing: { before: 280, after: 100 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: hex(palette.primary), space: 2 } },
        children: runs(section.title, { bold: true, color: hex(palette.primary), size: 28 }),
    }),
    ...(section.description ? [new Paragraph({ spacing: { after: 100 }, children: runs(section.description, { color: "6B7280", size: 17 }) })] : []),
    ...section.parts.flatMap((part) => partBlocks(palette, part)),
];

const LOGO_MAX_WIDTH_PX = 180;
const LOGO_MAX_HEIGHT_PX = 56; // ~1,5 cm

/** Logo no topo do documento, proporcional e limitada a uma caixa (nunca distorce nem estoura a página). */
const logoParagraph = (logo: ReportLogo): Paragraph => {
    const scale = Math.min(LOGO_MAX_WIDTH_PX / logo.width, LOGO_MAX_HEIGHT_PX / logo.height);
    return new Paragraph({
        spacing: { after: 120 },
        children: [
            new ImageRun({
                type: logo.type,
                data: logo.data,
                transformation: { width: Math.max(1, Math.round(logo.width * scale)), height: Math.max(1, Math.round(logo.height * scale)) },
                altText: { name: "logo", title: "Logo", description: "Logo do relatório" },
            }),
        ],
    });
};

export const renderDocx = async (content: ReportContent, primaryColor?: string | null, logo?: ReportLogo | null): Promise<Buffer> => {
    const primary = resolveReportColor(primaryColor);
    const landscape = needsLandscape(content);
    const palette: Palette = { width: landscape ? LANDSCAPE_WIDTH_DXA : PORTRAIT_WIDTH_DXA, primary, headerText: readableTextColor(primary), zebra: tintColor(primary, 0.92), highlight: tintColor(primary, 0.78) };

    const document = new Document({
        creator: "Santa Avalia",
        title: stripControlChars(content.title),
        styles: { default: { document: { run: { font: "Calibri", size: BODY_SIZE } } } },
        sections: [
            {
                properties: { page: { size: { width: 11906, height: 16838, orientation: landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
                footers: {
                    default: new Footer({
                        children: [
                            new Paragraph({
                                alignment: AlignmentType.RIGHT,
                                children: [
                                    new TextRun({ children: ["Página ", PageNumber.CURRENT, " de ", PageNumber.TOTAL_PAGES], color: "6B7280", size: 15 }),
                                ],
                            }),
                        ],
                    }),
                },
                children: [
                    ...(logo ? [logoParagraph(logo)] : []),
                    new Paragraph({ heading: HeadingLevel.TITLE, spacing: { after: 60 }, children: runs(content.title, { bold: true, color: hex(primary), size: 40 }) }),
                    ...(content.subtitle ? [new Paragraph({ spacing: { after: 40 }, children: runs(content.subtitle, { color: "374151", size: 22 }) })] : []),
                    new Paragraph({ spacing: { after: 200 }, children: runs(`Gerado em ${formatReportTimestamp(content.generatedAt)}`, { color: "6B7280", size: 17 }) }),
                    ...content.sections.flatMap((section) => sectionBlocks(palette, section)),
                ],
            },
        ],
    });

    return Packer.toBuffer(document);
};
