import { Model, Schema, model } from "mongoose";
import { PresentationProjectDocument } from "@app-types/models/presentation.model.types";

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

// Cronômetro do projeto (configuração "Tempo por projeto"): rodando desde `runningSince`; pausado = só `accumulatedMs`.
const PresentationProjectTimerSchema = new Schema(
  {
    runningSince: { type: Date, default: null },
    accumulatedMs: { type: Number, default: 0 },
    updatedById: { type: Schema.Types.ObjectId, ref: "User", default: null },
    updatedByName: { type: String, default: null },
    updatedAt: { type: Date, default: null },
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
    timer: { type: PresentationProjectTimerSchema, default: null },
  },
  { timestamps: true },
);

export const PresentationProjectModel: Model<PresentationProjectDocument> =
  model<PresentationProjectDocument>("PresentationProject", PresentationProjectSchema);
