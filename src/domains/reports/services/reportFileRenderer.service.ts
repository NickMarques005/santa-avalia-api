import PDFDocument from "pdfkit";
import ExcelJS from "exceljs";
import { ReportDocument } from "@app-types/models/report.model.types";
import { ReportAggregationResult } from "./reportAggregation.service";

const csvEscape = (value: unknown): string => {
    if (value === null || value === undefined) return "";
    const str = typeof value === "object" ? JSON.stringify(value) : String(value);
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
};

/** Serialização direta, sem lib pesada, sem blocos chart (já filtrados em resolveReportBlocks). RDN §5. */
const renderCsv = (_report: ReportDocument, aggregation: ReportAggregationResult): Buffer => {
    const lines: string[] = [];

    lines.push("campo,valor");
    for (const [key, value] of Object.entries(aggregation.mandatory)) {
        lines.push(`${csvEscape(key)},${csvEscape(value)}`);
    }

    for (const [blockId, block] of Object.entries(aggregation.blocks)) {
        lines.push("");
        lines.push(`# ${blockId}`);
        if (!block.available) {
            lines.push(`pendente,${csvEscape(block.pendingReason)}`);
            continue;
        }
        if (Array.isArray(block.data)) {
            for (const row of block.data) {
                lines.push(csvEscape(row));
            }
        } else {
            lines.push(csvEscape(block.data));
        }
    }

    return Buffer.from(lines.join("\n"), "utf-8");
};

/**
 * PDFKit, não Puppeteer — JS puro, sem processo Chromium por render (custo
 * de memória/zumbi sob concorrência), roda bem dentro de um worker BullMQ.
 * Layout é cabeçalho + tabelas simples, exatamente o que PDFKit resolve sem
 * precisar de HTML/CSS. Gráficos (blocos `chart: true`) ainda dependem da
 * camada de agregação (Tarefa 4 Fase B) — aparecem como "pendente" até lá.
 */
const renderPdf = (report: ReportDocument, aggregation: ReportAggregationResult): Promise<Buffer> => {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({ margin: 50 });
        const chunks: Buffer[] = [];
        doc.on("data", (chunk: Buffer) => chunks.push(chunk));
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", reject);

        const primaryColor = report.appearance?.primaryColor || "#1a1a1a";

        doc.fillColor(primaryColor).fontSize(20).text(report.title, { underline: false });
        doc.moveDown(1.5);

        doc.fillColor("#000000").fontSize(14).text("Dados principais");
        doc.moveDown(0.5);
        doc.fontSize(10);
        for (const [key, value] of Object.entries(aggregation.mandatory)) {
            doc.text(`${key}: ${formatScalar(value)}`);
        }

        for (const [blockId, block] of Object.entries(aggregation.blocks)) {
            doc.moveDown(1);
            doc.fillColor(primaryColor).fontSize(13).text(blockId);
            doc.fillColor("#000000").fontSize(10);

            if (!block.available) {
                doc.fillColor("#888888").text(`Pendente: ${block.pendingReason}`);
                doc.fillColor("#000000");
                continue;
            }

            if (Array.isArray(block.data)) {
                if (block.data.length === 0) {
                    doc.text("Sem dados.");
                } else {
                    for (const row of block.data) {
                        doc.text(`• ${formatScalar(row)}`);
                    }
                }
            } else {
                doc.text(formatScalar(block.data));
            }
        }

        doc.end();
    });
};

const formatScalar = (value: unknown): string => {
    if (value === null || value === undefined) return "-";
    if (typeof value === "object") return JSON.stringify(value);
    return String(value);
};

/**
 * ExcelJS — única lib ativamente mantida com estilo + gráfico nativo na
 * escrita (SheetJS/`xlsx` free está congelado desde 2022). Uma sheet por
 * bloco (nome truncado ao limite de 31 chars do Excel); pra volumes grandes
 * (ex: `comparative`/`event` com muitas linhas), trocar pra
 * `ExcelJS.stream.xlsx.WorkbookWriter` mantém memória baixa independente do
 * volume — ainda não necessário no tamanho de dado atual.
 */
const renderXlsx = async (report: ReportDocument, aggregation: ReportAggregationResult): Promise<Buffer> => {
    const workbook = new ExcelJS.Workbook();
    const primaryColor = (report.appearance?.primaryColor || "1a1a1a").replace("#", "");
    const headerFill: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${primaryColor}` } };

    const summarySheet = workbook.addWorksheet("Resumo");
    summarySheet.columns = [{ header: "Campo", key: "campo", width: 30 }, { header: "Valor", key: "valor", width: 50 }];
    summarySheet.getRow(1).eachCell((cell) => {
        cell.fill = headerFill;
        cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    });
    for (const [key, value] of Object.entries(aggregation.mandatory)) {
        summarySheet.addRow({ campo: key, valor: formatScalar(value) });
    }

    for (const [blockId, block] of Object.entries(aggregation.blocks)) {
        const sheet = workbook.addWorksheet(blockId.slice(0, 31));

        if (!block.available) {
            sheet.addRow(["Pendente", block.pendingReason]);
            continue;
        }

        if (Array.isArray(block.data) && block.data.length > 0 && typeof block.data[0] === "object" && block.data[0] !== null) {
            const columns = Object.keys(block.data[0] as Record<string, unknown>);
            sheet.columns = columns.map((c) => ({ header: c, key: c, width: 20 }));
            sheet.getRow(1).eachCell((cell) => {
                cell.fill = headerFill;
                cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
            });
            for (const row of block.data) sheet.addRow(row as Record<string, unknown>);
        } else if (Array.isArray(block.data)) {
            for (const row of block.data) sheet.addRow([formatScalar(row)]);
        } else {
            sheet.addRow([formatScalar(block.data)]);
        }
    }

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer);
};

/** Ponto único de renderização por formato, chamado pelo worker `generate-report`. */
export const renderReportFile = async (report: ReportDocument, aggregation: ReportAggregationResult): Promise<Buffer> => {
    switch (report.format) {
        case "csv":
            return renderCsv(report, aggregation);
        case "pdf":
            return renderPdf(report, aggregation);
        case "xlsx":
            return renderXlsx(report, aggregation);
    }
};
