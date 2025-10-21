import { Schema, model } from "mongoose";
import { IEvaluation } from "@app-types/models/evaluation.model.types";

const EvaluationSchema = new Schema<IEvaluation>(
    {
        projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
        evaluatorId: { type: Schema.Types.ObjectId, ref: "User", required: true },
        comment: { type: String },
    },
    { timestamps: true }
);

export const EvaluationModel = model<IEvaluation>("Evaluation", EvaluationSchema);