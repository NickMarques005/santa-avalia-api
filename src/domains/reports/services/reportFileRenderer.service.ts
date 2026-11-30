import { ReportDocument } from "@domains/reports/models/report.model.types";
import { ReportContent } from "../documents/reportDocument.types";
import { renderCsv } from "../renderers/csv.renderer";
import { renderPdf } from "../renderers/pdf.renderer";
import { renderXlsx } from "../renderers/xlsx.renderer";
import { renderDocx } from "../renderers/docx.renderer";
import { resolveReportLogo } from "./reportLogo.service";

/**
 * Ponto único de renderização por formato, chamado pelo worker `generate-report`. Os blocos já chegam filtrados (só os
 * pedidos, em PT-BR — `reportAggregation.service`); cada renderizador só formata o mesmo `ReportContent`.
 */
export const renderReportFile = async (report: ReportDocument, content: ReportContent): Promise<Buffer> => {
    const primaryColor = report.appearance?.primaryColor;
    switch (report.format) {
        case "csv":
            return renderCsv(content);
        case "pdf":
            return renderPdf(content, primaryColor, await resolveReportLogo(report.appearance));
        case "xlsx":
            return renderXlsx(content, primaryColor, report.appearance?.tableTheme);
        case "docx":
            return renderDocx(content, primaryColor, await resolveReportLogo(report.appearance));
    }
};
