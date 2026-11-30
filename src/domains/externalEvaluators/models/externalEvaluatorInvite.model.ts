import { Model, Schema, model } from "mongoose";
import {
    EXTERNAL_INVITE_STATUSES,
    ExternalEvaluatorInviteDocument,
} from "@domains/externalEvaluators/models/externalEvaluatorInvite.model.types";
import { auditPlugin } from "@resources/database/mongo/plugins/audit.plugin";

const targetSchema = new Schema(
    {
        projectId: { type: Schema.Types.ObjectId, required: true },
        formId: { type: Schema.Types.ObjectId, ref: "Form", required: true },
    },
    { _id: false },
);

const externalEvaluatorInviteSchema = new Schema<ExternalEvaluatorInviteDocument>(
    {
        contextType: { type: String, enum: ["event", "presentation"], required: true },
        // Obrigatório/exclusivo por contextType — validado no DTO, como em Evaluation.
        eventId: { type: Schema.Types.ObjectId, ref: "Academic_Event", default: null },
        presentationId: { type: Schema.Types.ObjectId, ref: "Presentation", default: null },
        name: { type: String, required: true, trim: true },
        email: { type: String, required: true, trim: true, lowercase: true },
        tokenHash: { type: String, required: true },
        status: { type: String, enum: EXTERNAL_INVITE_STATUSES, default: "active" },
        expiresAt: { type: Date, default: null },
        targets: { type: [targetSchema], default: [] },
        accessCount: { type: Number, default: 0 },
        lastAccessAt: { type: Date, default: null },
        invitedById: { type: Schema.Types.ObjectId, ref: "User", required: true },
        revokedAt: { type: Date, default: null },
        revokedById: { type: Schema.Types.ObjectId, ref: "User", default: null },
    },
    { timestamps: true },
);

externalEvaluatorInviteSchema.plugin(auditPlugin);

externalEvaluatorInviteSchema.index({ tokenHash: 1 }, { unique: true });
externalEvaluatorInviteSchema.index({ eventId: 1, status: 1 });
externalEvaluatorInviteSchema.index({ presentationId: 1, status: 1 });

export const ExternalEvaluatorInviteModel: Model<ExternalEvaluatorInviteDocument> = model<ExternalEvaluatorInviteDocument>(
    "ExternalEvaluatorInvite",
    externalEvaluatorInviteSchema,
);
