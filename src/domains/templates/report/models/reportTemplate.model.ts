import { Model, Schema, model } from "mongoose";
import { ReportTemplateDocument } from "@domains/templates/report/models/reportTemplate.model.types";
import { REPORT_CONTEXTS, REPORT_TYPES, REPORT_FORMATS, REPORT_GROUP_BY_TYPES } from "@domains/reports/models/report.model.types";
import { auditPlugin } from "@resources/database/mongo/plugins/audit.plugin";
import { lifecyclePlugin } from "@resources/database/mongo/plugins/lifycycle.plugin";
import { generalTemplatePlugin } from "@domains/templates/shared/generalTemplate.plugin";

const reportTemplateAppearanceSchema = new Schema(
  {
    primaryColor: { type: String },
    logoUrl: { type: String },
    logoImageId: { type: String },
    showLogo: { type: Boolean },
    tableTheme: { type: String },
  },
  { _id: false },
);

const reportTemplateSchema = new Schema<ReportTemplateDocument>(
  {
    title: { type: String, required: true },
    description: { type: String, default: "" },
    templateType: { type: String, enum: ["discipline", "form", "report"], required: true, default: "report" },
    // Ausente = "event" (sem migração).
    context: { type: String, enum: REPORT_CONTEXTS },
    reportType: { type: String, enum: REPORT_TYPES, required: true },
    format: { type: String, enum: REPORT_FORMATS, required: true },
    // default undefined: ausente = "todas as peças" (≠ `[]` = só o mandatório).
    blocks: { type: [String], default: undefined },
    // Mixed (e não Map) pra sair como objeto puro na resposta; o formato { id: inteiro } é validado no DTO.
    blockParams: { type: Schema.Types.Mixed, default: undefined },
    groupBy: { type: String, enum: REPORT_GROUP_BY_TYPES, default: null },
    appearance: { type: reportTemplateAppearanceSchema, default: null },
  },
  { timestamps: true },
);

reportTemplateSchema.plugin(generalTemplatePlugin);
reportTemplateSchema.plugin(lifecyclePlugin);
reportTemplateSchema.plugin(auditPlugin);

export const ReportTemplateModel: Model<ReportTemplateDocument> = model<ReportTemplateDocument>(
  "Report_Template",
  reportTemplateSchema,
);
