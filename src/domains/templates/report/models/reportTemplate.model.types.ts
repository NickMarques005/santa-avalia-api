import { AuditableDocument } from "../../../../types/mongoose/auditableDocument.types";
import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";
import { TemplateType } from "@app-types/features/template/template.types";
import { IGeneralTemplateFields } from "../../discipline/models/templateDiscipline.model.types";
import { GroupByType, IReportAppearance, ReportFormatType, ReportContext, ReportType } from "../../../reports/models/report.model.types";

export interface IReportTemplate extends IGeneralTemplateFields {
  title: string;
  description?: string;
  templateType: TemplateType; // fixo "report" neste model
  /** Ausente = evento (templates anteriores à apresentação). */
  context?: ReportContext;
  reportType: ReportType;
  /** Formato padrão ao aplicar — o usuário ainda pode trocar no painel de geração. */
  format: ReportFormatType;
  /** Ausente = todas as peças; `[]` = só o conteúdo mandatório (mesma semântica de `POST /reports/generate`). */
  blocks?: string[];
  blockParams?: Record<string, number>;
  groupBy?: GroupByType;
  appearance?: IReportAppearance | null;
}

export type ReportTemplateDocument = AuditableDocument<WithLifecycle<IReportTemplate>>;
