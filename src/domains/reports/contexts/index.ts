import { ReportContext, ReportDocument } from "@domains/reports/models/report.model.types";
import { eventReportContext } from "./event.context";
import { presentationReportContext } from "./presentation.context";
import { ReportContextAdapter } from "./reportContext.types";

export * from "./reportContext.types";

const REPORT_CONTEXT_ADAPTERS: Record<ReportContext, ReportContextAdapter> = {
    event: eventReportContext,
    presentation: presentationReportContext,
};

/** Relatórios anteriores à apresentação não gravaram `context`: são de evento. */
export const reportContextOf = (report: Pick<ReportDocument, "context">): ReportContext => report.context ?? "event";

export const getReportContext = (context: ReportContext | undefined): ReportContextAdapter => REPORT_CONTEXT_ADAPTERS[context ?? "event"];
