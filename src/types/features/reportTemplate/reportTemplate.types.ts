import { GeneralTemplate } from "@app-types/features/template/template.types";
import { GroupByType, IReportAppearance, ReportFormatType, ReportType } from "@app-types/models/report.model.types";

export type ReportTemplate = GeneralTemplate & {
  templateType: "report";
  title: string;
  description?: string;
  reportType: ReportType;
  format: ReportFormatType;
  blocks?: string[];
  blockParams?: Record<string, number>;
  groupBy?: GroupByType;
  appearance?: IReportAppearance | null;
};
