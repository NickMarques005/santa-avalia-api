import { Model, Schema, model } from "mongoose";
import { PROJECT_RESULT_STATUSES, ProjectResultDocument } from "@app-types/models/projectResult.model.types";

const formScoreSchema = new Schema(
    {
        formAssignmentId: { type: Schema.Types.ObjectId, required: true },
        formId: { type: Schema.Types.ObjectId, required: true },
        round: { type: Number, required: true },
        relativeWeight: { type: Number, required: true },
        maxScore: { type: Number, required: true },
        percentage: { type: Number, required: true },
        score: { type: Number, required: true },
        evaluationsCount: { type: Number, required: true },
        discardedCount: { type: Number, required: true },
        outlierEvaluationIds: { type: [Schema.Types.ObjectId], default: [] },
    },
    { _id: false },
);

const projectResultSchema = new Schema<ProjectResultDocument>(
    {
        eventId: { type: Schema.Types.ObjectId, ref: "Academic_Event", required: true },
        projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
        finalPercentage: { type: Number, default: null },
        displayScore: { type: Number, default: null },
        displayMaxScore: { type: Number, default: 10 },
        perFormScores: { type: [formScoreSchema], default: [] },
        evaluationsCount: { type: Number, default: 0 },
        status: { type: String, enum: PROJECT_RESULT_STATUSES, default: "provisional" },
        method: { type: String, enum: ["simpleMean", "weightedMean"], default: "simpleMean" },
        computedAt: { type: Date, default: null },
        staleAt: { type: Date, default: null },
        closingPercentage: { type: Number, default: null },
        closingDisplayScore: { type: Number, default: null },
        revisedAt: { type: Date, default: null },
        revision: { type: Number, default: 0 },
    },
    { timestamps: true },
);

// 1 resultado por (evento, projeto) — o "marcar defasado" é um upsert, nunca duplica.
projectResultSchema.index({ eventId: 1, projectId: 1 }, { unique: true });
// Varredura do loop de manutenção: só os defasados.
projectResultSchema.index({ staleAt: 1 }, { partialFilterExpression: { staleAt: { $type: "date" } } });

export const ProjectResultModel: Model<ProjectResultDocument> = model<ProjectResultDocument>("Project_Result", projectResultSchema);
