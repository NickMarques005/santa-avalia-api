import { Model, Schema, model } from "mongoose";
import { ReportScheduleDocument, SCHEDULE_FREQUENCIES } from "@app-types/models/reportSchedule.model.types";
import { REPORT_TYPES, REPORT_FORMATS, REPORT_GROUP_BY_TYPES } from "@app-types/models/report.model.types";
import { auditPlugin } from "@resources/database/mongo/plugins/audit.plugin";

const reportScheduleConfigSchema = new Schema(
    {
        type: { type: String, enum: REPORT_TYPES, required: true },
        format: { type: String, enum: REPORT_FORMATS, required: true },
        title: { type: String },
        filters: {
            eventId: { type: Schema.Types.ObjectId, ref: "Academic_Event" },
            projectId: { type: Schema.Types.ObjectId, ref: "Project" },
            evaluationId: { type: Schema.Types.ObjectId, ref: "Evaluation" },
            disciplineId: { type: Schema.Types.ObjectId, ref: "Discipline" },
            dateRange: { start: Date, end: Date },
        },
        blocks: { type: [String], default: undefined },
        blockParams: { type: Map, of: Number },
        groupBy: { type: String, enum: REPORT_GROUP_BY_TYPES, default: null },
        appearance: {
            primaryColor: { type: String },
            logoUrl: { type: String },
            logoImageId: { type: String },
            showLogo: { type: Boolean },
        },
    },
    { _id: false },
);

const reportScheduleSchema = new Schema<ReportScheduleDocument>(
    {
        reportConfig: { type: reportScheduleConfigSchema, required: true },
        frequency: { type: String, enum: SCHEDULE_FREQUENCIES, required: true },
        scheduledAt: { type: Date, default: null },
        weekday: { type: Number, min: 0, max: 6, default: null },
        hour: { type: Number, min: 0, max: 23, default: null },
        eventId: { type: Schema.Types.ObjectId, ref: "Academic_Event", default: null },
        enabled: { type: Boolean, default: true },
        lastRunAt: { type: Date, default: null },
        nextRunAt: { type: Date, default: null },
    },
    { timestamps: true },
);

reportScheduleSchema.plugin(auditPlugin);

// Filtro exato do job `check-report-schedules` (RDN §9).
reportScheduleSchema.index({ nextRunAt: 1, enabled: 1 });
reportScheduleSchema.index({ eventId: 1 });
reportScheduleSchema.index({ createdBy: 1 });

export const ReportScheduleModel: Model<ReportScheduleDocument> = model<ReportScheduleDocument>(
    "ReportSchedule",
    reportScheduleSchema,
);
