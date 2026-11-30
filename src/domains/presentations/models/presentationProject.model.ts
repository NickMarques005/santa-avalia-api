import { Model, Schema, model } from "mongoose";
import { PresentationProjectDocument } from "@domains/presentations/models/presentation.model.types";

const PresentationImageSchema = new Schema(
  {
    url: { type: String, required: true },
    imageId: { type: String, required: true },
  },
  { _id: false },
);

const PresentationProjectMemberSchema = new Schema(
  {
    name: { type: String, required: true },
    email: { type: String, default: null },
    ra: { type: String, default: null },
    isLeader: { type: Boolean, default: false },
  },
  { _id: false },
);

const PresentationFormEvaluatorsSchema = new Schema(
  {
    formId: { type: Schema.Types.ObjectId, ref: "Form", required: true },
    evaluatorIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
    claimed: { type: Boolean, default: false },
  },
  { _id: false },
);

const PresentationProjectSchema = new Schema<PresentationProjectDocument>(
  {
    presentationId: {
      type: Schema.Types.ObjectId,
      ref: "Presentation",
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: null },
    image: { type: PresentationImageSchema, default: null },
    groupMembers: { type: [PresentationProjectMemberSchema], default: [] },
    formIds: [{ type: Schema.Types.ObjectId, ref: "Form", default: [] }],
    disciplineIds: [{ type: Schema.Types.ObjectId, ref: "Discipline", default: [] }],
    totalGrade: { type: Number, default: null },
    // Avaliadores por formulário; formulário sem entrada = vínculo aberto (ver IPresentationFormEvaluators).
    formEvaluators: { type: [PresentationFormEvaluatorsSchema], default: [] },
  },
  { timestamps: true },
);

export const PresentationProjectModel: Model<PresentationProjectDocument> =
  model<PresentationProjectDocument>("PresentationProject", PresentationProjectSchema);
