import { Schema, model } from "mongoose";
import { IProject } from "../types/models/project";

const ProjectSchema = new Schema<IProject>(
    {
        eventId: { type: Schema.Types.ObjectId, ref: "Event", required: true },
        title: { type: String, required: true },
        description: { type: String },
        students: [{ type: String }],
        evaluatorForms: [{ type: Schema.Types.ObjectId, ref: "Evaluation" }],
    },
    { timestamps: true }
);

export const ProjectModel = model<IProject>("Project", ProjectSchema);