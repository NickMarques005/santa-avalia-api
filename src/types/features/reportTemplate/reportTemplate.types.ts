import { GeneralTemplate } from "@app-types/features/template/template.types";
import { GroupByType, IReportAppearance, ReportFormatType, ReportContext, ReportType } from "@domains/reports/models/report.model.types";

export type ReportTemplate = GeneralTemplate & {
  templateType: "report";
  title: string;
  description?: string;
  /** Ausente = evento. */
  context?: ReportContext;
  reportType: ReportType;
  format: ReportFormatType;
  blocks?: string[];
  blockParams?: Record<string, number>;
  groupBy?: GroupByType;
  appearance?: IReportAppearance | null;
};
