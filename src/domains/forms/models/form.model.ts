import { Schema, model } from "mongoose";
import { IForm, IFormQuestion, IFormSection } from "@app-types/models/form.model.types";

const formQuestionSchema = new Schema<IFormQuestion>(
    {
        id: { type: String, required: true },
        question: { type: String, required: true },
        type: { type: String, required: true },
        isRequired: { type: Boolean, required: true },
        options: [String],
        order: { type: Number, required: true },
        scale: {
            min: Number,
            max: Number,
            minLabel: String,
            maxLabel: String,
        },
    },
    { _id: false }
);

const formSectionSchema = new Schema<IFormSection>(
    {
        id: { type: String, required: true },
        title: { type: String, required: true },
        description: { type: String },
        order: { type: Number, required: true },
        questions: { type: [formQuestionSchema], required: true },
    },
    { _id: false }
);

const formSchema = new Schema<IForm>(
    {
        title: { type: String, required: true },
        description: { type: String },
        sections: { type: [formSectionSchema], required: true },
        createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
        updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
        eventId: { type: Schema.Types.ObjectId, ref: "Event", required: true },
        projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
        isPublished: { type: Boolean, default: false },
        publishedBy: { type: Schema.Types.ObjectId, ref: "User" },
        status: {
            type: String,
            enum: ["draft", "published", "archived"],
            default: "draft",
        },
    },
    { timestamps: true }
);

export const FormModel = model<IForm>("Form", formSchema);