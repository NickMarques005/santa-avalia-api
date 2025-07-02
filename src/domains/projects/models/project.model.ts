import { Schema, model } from "mongoose";
import { IProject, IProjectGroupMember } from "@app-types/models/project";

const projectGroupMemberSchema = new Schema<IProjectGroupMember>(
    {
        _id: { type: String, required: true },
        name: { type: String, required: true },
        email: { type: String, required: true },
        avatar: { type: String },
    },
    { _id: false }
);

const projectSchema = new Schema<IProject>(
    {
        name: { type: String, required: true },
        description: { type: String },
        groupMembers: { type: [projectGroupMemberSchema], required: true },
        eventId: { type: Schema.Types.ObjectId, ref: "Event", required: true },
        disciplineIds: [{ type: Schema.Types.ObjectId, ref: "Discipline" }],
        formId: { type: Schema.Types.ObjectId, ref: "Form" },
        grade: { type: String },
    },
    { timestamps: true }
);

export const ProjectModel = model<IProject>("Project", projectSchema);