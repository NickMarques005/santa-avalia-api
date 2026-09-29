import { Model, Schema, model } from "mongoose";
import { ReportShareLinkDocument, REPORT_SHARE_STATUSES } from "@app-types/models/reportShareLink.model.types";
import { auditPlugin } from "@resources/database/mongo/plugins/audit.plugin";

const reportShareLinkSchema = new Schema<ReportShareLinkDocument>(
    {
        reportId: { type: Schema.Types.ObjectId, ref: "Report", required: true },
        // SHA-256 do token — nunca o token em claro (RDN §10).
        tokenHash: { type: String, required: true },
        status: { type: String, enum: REPORT_SHARE_STATUSES, default: "active" },
        expiresAt: { type: Date, required: true },
        accessCount: { type: Number, default: 0 },
        maxAccesses: { type: Number, default: null },
        usedAt: { type: Date, default: null },
        revokedAt: { type: Date, default: null },
        revokedById: { type: Schema.Types.ObjectId, ref: "User", default: null },
    },
    { timestamps: true },
);

reportShareLinkSchema.plugin(auditPlugin);

reportShareLinkSchema.index({ tokenHash: 1 }, { unique: true });
reportShareLinkSchema.index({ reportId: 1 });

export const ReportShareLinkModel: Model<ReportShareLinkDocument> = model<ReportShareLinkDocument>(
    "ReportShareLink",
    reportShareLinkSchema,
);
