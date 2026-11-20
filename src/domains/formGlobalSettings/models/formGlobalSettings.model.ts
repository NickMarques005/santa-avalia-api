import mongoose, { Schema, Model } from "mongoose";
import { FormGlobalSettingsDocument } from "@app-types/models/formGlobalSettings.model.types";

// Um documento por usuário — auto-provisionado via upsert (ver repository), nunca criado explicitamente por um endpoint próprio.
const FormGlobalSettingsSchema = new Schema<FormGlobalSettingsDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    autoVersioningEnabled: { type: Boolean, required: true, default: true },
    defaultQuestionsRequired: { type: Boolean, required: true, default: false },
    confirmBeforeDeleteQuestion: { type: Boolean, required: true, default: false },
    formSessionOnExit: { type: String, required: true, default: "ask", enum: ["ask", "keep", "close"] },
    defaultThemeColor: {
      type: String,
      default: null,
      enum: ["blue", "purple", "wine", "red", "orange", "white", "green", "teal", "indigo", "yellow"],
    },
    defaultShowQuestionNumbers: { type: Boolean, required: true, default: true },
    defaultOneQuestionPerPage: { type: Boolean, required: true, default: false },
    defaultScoringMode: {
      type: String,
      required: true,
      default: "none",
      enum: ["none", "enabled"],
    },
    defaultMaxScore: { type: Number, required: true, default: 10 },
    defaultSubmissionMode: {
      type: String,
      required: true,
      default: "singleWithRevision",
      enum: ["single", "singleWithRevision", "multiple"],
    },
    defaultConfirmationMessage: { type: String, required: true, default: "" },
    defaultNotifyOnSubmission: { type: Boolean, required: true, default: true },
  },
  { timestamps: true },
);

FormGlobalSettingsSchema.index({ userId: 1 }, { unique: true });

export const FormGlobalSettingsModel: Model<FormGlobalSettingsDocument> =
  mongoose.model<FormGlobalSettingsDocument>("Form_Global_Settings", FormGlobalSettingsSchema);
