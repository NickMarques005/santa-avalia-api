import { ReportBarItem, ReportColumnChartBin, ReportScatterPoint, ReportValueKind } from "../documents/reportDocument.types";
import { formatReportCell, toWinAnsi } from "../helpers/reportFormat.helper";

/**
 * Gráficos em VETOR desenhados direto com o PDFKit (D7.7): sem navegador headless, sem rasterizador, sem dependência
 * nova. Cada função recebe a posição inicial, devolve a ALTURA usada e nunca quebra página no meio de um gráfico — o
 * chamador reserva o espaço (`ensureSpace`) com `*_HEIGHT` antes.
 */

export interface ChartPalette {
    primary: string;
    track: string;
    grid: string;
    text: string;
    muted: string;
}

export const BAR_ROW_HEIGHT = 17;
export const COLUMN_CHART_HEIGHT = 190;
export const SCATTER_CHART_HEIGHT = 230;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));

/** Teto "redondo" do eixo (1, 2, 5, 10, 20…) ≥ máximo, para as linhas de grade caírem em números inteiros bonitos. */
export const niceCeil = (value: number): number => {
    if (!(value > 0)) return 1;
    const exponent = Math.floor(Math.log10(value));
    const base = 10 ** exponent;
    for (const step of [1, 2, 2.5, 5, 10]) {
        if (value <= step * base) return step * base;
    }
    return 10 * base;
};

export const drawBarChart = (
    doc: PDFKit.PDFDocument,
    x: number,
    y: number,
    width: number,
    items: ReportBarItem[],
    valueKind: ReportValueKind,
    palette: ChartPalette,
): number => {
    const labelWidth = width * 0.36;
    const valueWidth = 46;
    const barX = x + labelWidth + 6;
    const barWidth = width - labelWidth - valueWidth - 12;
    let cursor = y;

    doc.font("Helvetica").fontSize(8.5);
    for (const item of items) {
        const ratio = item.max > 0 ? clamp01(item.value / item.max) : 0;
        doc.fillColor(palette.text).text(toWinAnsi(item.label), x, cursor + 3, { width: labelWidth, height: BAR_ROW_HEIGHT - 4, ellipsis: true, lineBreak: false });
        doc.rect(barX, cursor + 3, barWidth, BAR_ROW_HEIGHT - 7).fill(palette.track);
        if (ratio > 0) doc.rect(barX, cursor + 3, Math.max(1, barWidth * ratio), BAR_ROW_HEIGHT - 7).fill(palette.primary);
        doc.fillColor(palette.text).text(formatReportCell(item.value, valueKind), barX + barWidth + 6, cursor + 3, { width: valueWidth, align: "right", lineBreak: false });
        cursor += BAR_ROW_HEIGHT;
    }
    return cursor - y;
};

export const drawColumnChart = (
    doc: PDFKit.PDFDocument,
    x: number,
    y: number,
    width: number,
    bins: ReportColumnChartBin[],
    xLabel: string,
    yLabel: string,
    palette: ChartPalette,
): number => {
    const axisLeft = x + 30;
    const plotWidth = width - 36;
    const plotTop = y + 14;
    const plotHeight = COLUMN_CHART_HEIGHT - 52;
    const maxValue = niceCeil(Math.max(1, ...bins.map((bin) => bin.value)));

    doc.font("Helvetica").fontSize(7.5).fillColor(palette.muted).text(toWinAnsi(yLabel), x, y, { width: width, lineBreak: false });

    const ticks = 4;
    for (let tick = 0; tick <= ticks; tick++) {
        const value = (maxValue / ticks) * tick;
        const lineY = plotTop + plotHeight - (plotHeight * tick) / ticks;
        doc.moveTo(axisLeft, lineY).lineTo(axisLeft + plotWidth, lineY).lineWidth(0.4).strokeColor(palette.grid).stroke();
        doc.fillColor(palette.muted).text(String(Number.isInteger(value) ? value : value.toFixed(1)), x, lineY - 3, { width: 26, align: "right", lineBreak: false });
    }

    const slot = plotWidth / bins.length;
    const barWidth = slot * 0.66;
    bins.forEach((bin, index) => {
        const barHeight = (plotHeight * clamp01(bin.value / maxValue)) || 0;
        const barX = axisLeft + slot * index + (slot - barWidth) / 2;
        if (barHeight > 0) doc.rect(barX, plotTop + plotHeight - barHeight, barWidth, barHeight).fill(palette.primary);
        if (bin.value > 0) {
            doc.fillColor(palette.text).fontSize(7.5).text(String(bin.value), barX - 4, plotTop + plotHeight - barHeight - 10, { width: barWidth + 8, align: "center", lineBreak: false });
        }
        doc.fillColor(palette.muted).fontSize(7.5).text(toWinAnsi(bin.label), axisLeft + slot * index, plotTop + plotHeight + 4, { width: slot, align: "center", lineBreak: false });
    });

    doc.fillColor(palette.muted).fontSize(8).text(toWinAnsi(xLabel), axisLeft, plotTop + plotHeight + 20, { width: plotWidth, align: "center", lineBreak: false });
    return COLUMN_CHART_HEIGHT;
};

export const drawScatterChart = (
    doc: PDFKit.PDFDocument,
    x: number,
    y: number,
    width: number,
    points: ReportScatterPoint[],
    xLabel: string,
    yLabel: string,
    palette: ChartPalette,
    limits: { xMax?: number; yMax?: number } = {},
): number => {
    const axisLeft = x + 34;
    const plotWidth = width - 44;
    const plotTop = y + 14;
    const plotHeight = SCATTER_CHART_HEIGHT - 56;
    const xMax = limits.xMax ?? niceCeil(Math.max(1, ...points.map((point) => point.x)));
    const yMax = limits.yMax ?? niceCeil(Math.max(1, ...points.map((point) => point.y)));

    doc.font("Helvetica").fontSize(7.5).fillColor(palette.muted).text(toWinAnsi(yLabel), x, y, { width, lineBreak: false });

    const ticks = 5;
    for (let tick = 0; tick <= ticks; tick++) {
        const yValue = (yMax / ticks) * tick;
        const lineY = plotTop + plotHeight - (plotHeight * tick) / ticks;
        doc.moveTo(axisLeft, lineY).lineTo(axisLeft + plotWidth, lineY).lineWidth(0.4).strokeColor(palette.grid).stroke();
        doc.fillColor(palette.muted).text(String(Math.round(yValue * 10) / 10), x, lineY - 3, { width: 30, align: "right", lineBreak: false });

        const xValue = (xMax / ticks) * tick;
        const lineX = axisLeft + (plotWidth * tick) / ticks;
        doc.moveTo(lineX, plotTop).lineTo(lineX, plotTop + plotHeight).lineWidth(0.4).strokeColor(palette.grid).stroke();
        doc.fillColor(palette.muted).text(String(Math.round(xValue * 10) / 10), lineX - 15, plotTop + plotHeight + 4, { width: 30, align: "center", lineBreak: false });
    }

    doc.save();
    doc.fillOpacity(0.75);
    for (const point of points) {
        const cx = axisLeft + plotWidth * clamp01(point.x / xMax);
        const cy = plotTop + plotHeight - plotHeight * clamp01(point.y / yMax);
        doc.circle(cx, cy, 3.2).fill(palette.primary);
    }
    doc.restore();

    doc.fillColor(palette.muted).fontSize(8).text(toWinAnsi(xLabel), axisLeft, plotTop + plotHeight + 20, { width: plotWidth, align: "center", lineBreak: false });
    return SCATTER_CHART_HEIGHT;
};
