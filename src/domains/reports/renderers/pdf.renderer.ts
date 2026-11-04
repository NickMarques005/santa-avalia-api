import PDFDocument from "pdfkit";
import { ReportColumn, ReportContent, ReportLogo, ReportPart, ReportSection } from "../documents/reportDocument.types";
import {
    formatReportCell,
    formatReportTimestamp,
    readableTextColor,
    resolveReportColor,
    tintColor,
    toWinAnsi,
} from "../helpers/reportFormat.helper";
import { allocateColumnWidths, measureColumns, needsLandscape, splitTableColumns } from "../helpers/reportColumnLayout.helper";
import {
    BAR_ROW_HEIGHT,
    COLUMN_CHART_HEIGHT,
    ChartPalette,
    SCATTER_CHART_HEIGHT,
    drawBarChart,
    drawColumnChart,
    drawScatterChart,
} from "./pdfCharts";

/**
 * PDFKit, não Puppeteer — JS puro, sem processo Chromium por render (custo de memória/zumbi sob concorrência), roda
 * bem dentro de um worker BullMQ. Layout: faixa de cabeçalho na cor do evento, seções com tabelas paginadas (cabeçalho
 * repetido), gráficos vetoriais e rodapé "Página X de Y". Só a fonte padrão (WinAnsi) — todo texto passa por
 * `toWinAnsi`.
 */

const PAGE_MARGIN = 48;
const TABLE_FONT_SIZE = 8.5;
const CELL_PADDING = 4;
const MAX_CELL_CHARS = 1200;

interface Ctx {
    doc: PDFKit.PDFDocument;
    left: number;
    width: number;
    palette: ChartPalette;
    headerText: string;
    zebra: string;
    highlight: string;
    logo: ReportLogo | null;
}

const pageBottom = (doc: PDFKit.PDFDocument): number => doc.page.height - doc.page.margins.bottom;

/** Garante `height` livre na página atual; senão abre outra. */
const ensureSpace = (ctx: Ctx, height: number): void => {
    if (ctx.doc.y + height > pageBottom(ctx.doc)) ctx.doc.addPage();
};

const clampText = (text: string): string => (text.length > MAX_CELL_CHARS ? `${text.slice(0, MAX_CELL_CHARS)}…` : text);

const LOGO_TILE = 46;
const LOGO_TILE_GAP = 12;

const drawHeader = (ctx: Ctx, content: ReportContent): void => {
    const { doc, logo } = ctx;
    // Com logo, o texto começa depois do "azulejo" branco que a abriga — assim ela lê bem em qualquer cor principal.
    const textLeft = logo ? ctx.left + LOGO_TILE + LOGO_TILE_GAP : ctx.left;
    const innerWidth = ctx.width - 24 - (textLeft - ctx.left);

    doc.font("Helvetica-Bold").fontSize(18);
    const titleHeight = doc.heightOfString(toWinAnsi(content.title), { width: innerWidth });
    doc.font("Helvetica").fontSize(10);
    const subtitleHeight = content.subtitle ? doc.heightOfString(toWinAnsi(content.subtitle), { width: innerWidth }) + 4 : 0;
    const textBlock = titleHeight + subtitleHeight + 34;
    const bandHeight = logo ? Math.max(textBlock, LOGO_TILE + 24) : textBlock;
    const bandTop = PAGE_MARGIN - 20;

    doc.rect(ctx.left - 12, bandTop, ctx.width + 24, bandHeight).fill(ctx.palette.primary);
    if (logo) {
        const tileY = bandTop + (bandHeight - LOGO_TILE) / 2;
        doc.roundedRect(ctx.left, tileY, LOGO_TILE, LOGO_TILE, 8).fill("#ffffff");
        doc.image(logo.data, ctx.left + 4, tileY + 4, { fit: [LOGO_TILE - 8, LOGO_TILE - 8], align: "center", valign: "center" });
    }
    // Centraliza o texto na faixa quando a logo a deixa mais alta que o texto.
    const textTop = bandTop + 12 + (bandHeight - textBlock) / 2;
    doc.fillColor(ctx.headerText).font("Helvetica-Bold").fontSize(18).text(toWinAnsi(content.title), textLeft, textTop, { width: innerWidth });
    if (content.subtitle) {
        doc.font("Helvetica").fontSize(10).text(toWinAnsi(content.subtitle), textLeft, doc.y + 2, { width: innerWidth });
    }
    doc.font("Helvetica").fontSize(8.5).text(`Gerado em ${formatReportTimestamp(content.generatedAt)}`, textLeft, doc.y + 4, { width: innerWidth });
    doc.y = bandTop + bandHeight + 16;
    doc.x = ctx.left;
};

/** Espaço mínimo para o COMEÇO de uma parte não ficar numa página e o resto na seguinte (título órfão). */
const minSpaceFor = (part: ReportPart | undefined): number => {
    switch (part?.type) {
        case "columnChart":
            return COLUMN_CHART_HEIGHT + 24;
        case "scatterChart":
            return SCATTER_CHART_HEIGHT + 24;
        case "barChart":
            return BAR_ROW_HEIGHT * Math.min(3, part.items.length) + 24;
        case "table":
            return 90;
        case "keyValue":
            return 60;
        default:
            return 36;
    }
};

const drawSectionTitle = (ctx: Ctx, section: ReportSection): void => {
    const { doc } = ctx;
    ensureSpace(ctx, 44 + minSpaceFor(section.parts[0]));
    doc.moveDown(0.6);
    doc.font("Helvetica-Bold").fontSize(13).fillColor(ctx.palette.primary).text(toWinAnsi(section.title), ctx.left, doc.y, { width: ctx.width });
    const lineY = doc.y + 2;
    doc.moveTo(ctx.left, lineY).lineTo(ctx.left + ctx.width, lineY).lineWidth(0.8).strokeColor(ctx.palette.primary).stroke();
    doc.y = lineY + 8;
    doc.x = ctx.left;
    if (section.description) {
        doc.font("Helvetica").fontSize(8.5).fillColor(ctx.palette.muted).text(toWinAnsi(section.description), ctx.left, doc.y, { width: ctx.width });
        doc.moveDown(0.4);
    }
};

const drawKeyValue = (ctx: Ctx, entries: Extract<ReportPart, { type: "keyValue" }>["entries"]): void => {
    const { doc } = ctx;
    const labelWidth = ctx.width * 0.4;
    const valueWidth = ctx.width - labelWidth - CELL_PADDING * 2;

    entries.forEach((entry, index) => {
        const label = toWinAnsi(clampText(entry.label));
        const value = toWinAnsi(clampText(formatReportCell(entry.value, entry.kind)));
        doc.font("Helvetica-Bold").fontSize(9);
        const labelHeight = doc.heightOfString(label, { width: labelWidth - CELL_PADDING * 2 });
        doc.font("Helvetica").fontSize(9);
        const valueHeight = doc.heightOfString(value, { width: valueWidth });
        const rowHeight = Math.max(labelHeight, valueHeight) + CELL_PADDING * 2;

        ensureSpace(ctx, rowHeight);
        const y = doc.y;
        if (index % 2 === 0) doc.rect(ctx.left, y, ctx.width, rowHeight).fill(ctx.zebra);
        doc.font("Helvetica-Bold").fontSize(9).fillColor(ctx.palette.muted).text(label, ctx.left + CELL_PADDING, y + CELL_PADDING, { width: labelWidth - CELL_PADDING * 2 });
        doc.font("Helvetica").fontSize(9).fillColor(ctx.palette.text).text(value, ctx.left + labelWidth, y + CELL_PADDING, { width: valueWidth });
        doc.y = y + rowHeight;
        doc.x = ctx.left;
    });
    doc.moveDown(0.6);
};

const drawTable = (ctx: Ctx, part: Extract<ReportPart, { type: "table" }>): void => {
    const { doc } = ctx;
    const columns: ReportColumn[] = part.columns;
    const measure = (text: string, bold: boolean): number => {
        doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(TABLE_FONT_SIZE);
        return doc.widthOfString(toWinAnsi(text)) + CELL_PADDING * 2 + 1;
    };
    const widths = allocateColumnWidths(measureColumns(columns, part.rows, measure), ctx.width);
    const highlighted = new Set(part.highlightRows ?? []);
    const totals = new Set(part.totalRows ?? []);
    const isBold = (rowIndex: number): boolean => highlighted.has(rowIndex) || totals.has(rowIndex);

    const drawHeaderRow = (): void => {
        doc.font("Helvetica-Bold").fontSize(TABLE_FONT_SIZE);
        const labels = columns.map((column) => toWinAnsi(column.label));
        const height = Math.max(...labels.map((label, index) => doc.heightOfString(label, { width: widths[index] - CELL_PADDING * 2 }))) + CELL_PADDING * 2;
        const y = doc.y;
        doc.rect(ctx.left, y, ctx.width, height).fill(ctx.palette.primary);
        let x = ctx.left;
        labels.forEach((label, index) => {
            doc.fillColor(ctx.headerText).text(label, x + CELL_PADDING, y + CELL_PADDING, { width: widths[index] - CELL_PADDING * 2, align: columns[index].align ?? "left" });
            x += widths[index];
        });
        doc.y = y + height;
    };

    ensureSpace(ctx, 60);
    drawHeaderRow();

    part.rows.forEach((row, rowIndex) => {
        const texts = columns.map((column) => toWinAnsi(clampText(formatReportCell(row[column.key], column.kind))));
        doc.font(isBold(rowIndex) ? "Helvetica-Bold" : "Helvetica").fontSize(TABLE_FONT_SIZE);
        const height = Math.max(...texts.map((text, index) => doc.heightOfString(text, { width: widths[index] - CELL_PADDING * 2 }))) + CELL_PADDING * 2;

        if (doc.y + height > pageBottom(doc)) {
            doc.addPage();
            drawHeaderRow();
        }
        const y = doc.y;
        if (totals.has(rowIndex)) doc.rect(ctx.left, y, ctx.width, height).fill(ctx.palette.primary);
        else if (highlighted.has(rowIndex)) doc.rect(ctx.left, y, ctx.width, height).fill(ctx.highlight);
        else if (rowIndex % 2 === 1) doc.rect(ctx.left, y, ctx.width, height).fill(ctx.zebra);

        doc.font(isBold(rowIndex) ? "Helvetica-Bold" : "Helvetica").fontSize(TABLE_FONT_SIZE).fillColor(totals.has(rowIndex) ? ctx.headerText : ctx.palette.text);
        let x = ctx.left;
        texts.forEach((text, index) => {
            doc.text(text, x + CELL_PADDING, y + CELL_PADDING, { width: widths[index] - CELL_PADDING * 2, align: columns[index].align ?? "left" });
            x += widths[index];
        });
        doc.y = y + height;
    });
    doc.x = ctx.left;
    doc.moveDown(0.8);
};

const drawChartTitle = (ctx: Ctx, title: string | undefined): void => {
    if (!title) return;
    ctx.doc.font("Helvetica-Bold").fontSize(9.5).fillColor(ctx.palette.text).text(toWinAnsi(title), ctx.left, ctx.doc.y, { width: ctx.width });
    ctx.doc.moveDown(0.3);
};

const drawPart = (ctx: Ctx, part: ReportPart): void => {
    const { doc } = ctx;
    switch (part.type) {
        case "heading":
            ensureSpace(ctx, 44);
            doc.font("Helvetica-Bold").fontSize(10.5).fillColor(ctx.palette.text).text(toWinAnsi(part.text), ctx.left, doc.y + 2, { width: ctx.width });
            doc.moveDown(0.4);
            return;
        case "keyValue":
            drawKeyValue(ctx, part.entries);
            return;
        case "table":
            for (const columns of splitTableColumns(part.columns)) drawTable(ctx, { ...part, columns });
            return;
        case "paragraphs":
            doc.font("Helvetica").fontSize(9.5).fillColor(ctx.palette.text);
            for (const item of part.items) {
                doc.text(toWinAnsi(clampText(item)), ctx.left, doc.y, { width: ctx.width });
                doc.moveDown(0.5);
            }
            return;
        case "note":
            doc.font("Helvetica-Oblique").fontSize(8.5).fillColor(part.tone === "muted" ? ctx.palette.muted : ctx.palette.text).text(toWinAnsi(part.text), ctx.left, doc.y, { width: ctx.width });
            doc.moveDown(0.6);
            return;
        case "barChart": {
            ensureSpace(ctx, minSpaceFor(part));
            drawChartTitle(ctx, part.title);
            // Barras cabem em fatias: quebra de página entre linhas, nunca no meio de uma barra.
            for (let start = 0; start < part.items.length; ) {
                const room = Math.max(1, Math.floor((pageBottom(doc) - doc.y) / BAR_ROW_HEIGHT));
                if (room < 3 && start < part.items.length - 1) {
                    doc.addPage();
                    continue;
                }
                const slice = part.items.slice(start, start + room);
                const startY = doc.y;
                const used = drawBarChart(doc, ctx.left, startY, ctx.width, slice, part.valueKind, ctx.palette);
                // Os `text()` do gráfico já moveram doc.y: o Y final é sempre o inicial + a altura devolvida.
                doc.y = startY + used;
                start += slice.length;
                if (start < part.items.length) doc.addPage();
            }
            doc.x = ctx.left;
            doc.moveDown(0.8);
            return;
        }
        case "columnChart": {
            ensureSpace(ctx, minSpaceFor(part));
            drawChartTitle(ctx, part.title);
            const startY = doc.y;
            const used = drawColumnChart(doc, ctx.left, startY, ctx.width, part.bins, part.xLabel, part.yLabel, ctx.palette);
            doc.y = startY + used;
            doc.x = ctx.left;
            doc.moveDown(0.6);
            return;
        }
        case "scatterChart": {
            ensureSpace(ctx, minSpaceFor(part));
            drawChartTitle(ctx, part.title);
            const startY = doc.y;
            const used = drawScatterChart(doc, ctx.left, startY, ctx.width, part.points, part.xLabel, part.yLabel, ctx.palette, { xMax: part.xMax, yMax: part.yMax });
            doc.y = startY + used;
            doc.x = ctx.left;
            doc.moveDown(0.6);
            return;
        }
    }
};

const drawFooters = (doc: PDFKit.PDFDocument, ctx: Ctx, title: string): void => {
    const range = doc.bufferedPageRange();
    for (let index = 0; index < range.count; index++) {
        doc.switchToPage(range.start + index);
        // Escrever abaixo da margem inferior faria o PDFKit abrir uma página nova: zera a margem só para o rodapé.
        const bottomMargin = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
        const y = doc.page.height - 30;
        doc.font("Helvetica").fontSize(7.5).fillColor(ctx.palette.muted);
        doc.text(toWinAnsi(title).slice(0, 90), ctx.left, y, { width: ctx.width * 0.7, lineBreak: false });
        doc.text(`Página ${index + 1} de ${range.count}`, ctx.left, y, { width: ctx.width, align: "right", lineBreak: false });
        doc.page.margins.bottom = bottomMargin;
    }
};

export const renderPdf = (content: ReportContent, primaryColor?: string | null, logo?: ReportLogo | null): Promise<Buffer> =>
    new Promise((resolve, reject) => {
        try {
            const primary = resolveReportColor(primaryColor);
            const doc = new PDFDocument({
                size: "A4",
                layout: needsLandscape(content) ? "landscape" : "portrait",
                margins: { top: PAGE_MARGIN, bottom: PAGE_MARGIN + 6, left: PAGE_MARGIN, right: PAGE_MARGIN },
                bufferPages: true,
                info: { Title: toWinAnsi(content.title), Author: "Santa Avalia", Creator: "Santa Avalia" },
            });
            const chunks: Buffer[] = [];
            doc.on("data", (chunk: Buffer) => chunks.push(chunk));
            doc.on("end", () => resolve(Buffer.concat(chunks)));
            doc.on("error", reject);

            const ctx: Ctx = {
                doc,
                left: PAGE_MARGIN,
                width: doc.page.width - PAGE_MARGIN * 2,
                palette: { primary, track: "#e5e7eb", grid: "#d1d5db", text: "#111827", muted: "#6b7280" },
                headerText: readableTextColor(primary),
                zebra: tintColor(primary, 0.92),
                highlight: tintColor(primary, 0.78),
                logo: logo ?? null,
            };

            drawHeader(ctx, content);
            for (const section of content.sections) {
                drawSectionTitle(ctx, section);
                for (const part of section.parts) drawPart(ctx, part);
            }
            drawFooters(doc, ctx, content.title);
            doc.end();
        } catch (error) {
            reject(error);
        }
    });
