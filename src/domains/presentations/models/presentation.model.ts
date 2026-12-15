import { Model, Schema, model } from "mongoose";
import { PresentationDocument } from "@domains/presentations/models/presentation.model.types";
import { auditPlugin } from "@resources/database/mongo/plugins/audit.plugin";
import { lifecyclePlugin } from "@resources/database/mongo/plugins/lifycycle.plugin";

const PresentationImageSchema = new Schema(
  {
    url: { type: String, required: true },
    imageId: { type: String, required: true },
  },
  { _id: false },
);

const PresentationPeriodSchema = new Schema(
  {
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    timezone: { type: String, default: null },
  },
  { _id: false },
);

const PresentationParticipantSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    joinedAt: { type: Date, default: Date.now },
    canManage: { type: Boolean, default: false },
  },
  { _id: false },
);

// Configurações da apresentação. Ausente = padrões abaixo.
const PresentationSettingsSchema = new Schema(
  {
    evaluation: {
      mode: { type: String, enum: ["free", "sequential"], default: "free" },
      projectTimerMinutes: { type: Number, default: null },
      allowEditAfterSubmit: { type: Boolean, default: true },
    },
    grading: {
      // Escala da nota final (resultado, ranking, corte). Docs antigos sem o campo = 10.
      maxGrade: { type: Number, default: 10 },
      passingGrade: { type: Number, default: null },
      // Padronizar notas dos formulários: as cópias usam a nota máxima e o corte da apresentação.
      syncFormGrades: { type: Boolean, default: true },
      formWeights: { type: [{ _id: false, formId: { type: Schema.Types.ObjectId, ref: "Form" }, weight: Number }], default: null },
    },
    forms: {
      allowGeneralComment: { type: Boolean, default: null },
    },
  },
  { _id: false },
);

const PresentationSchema = new Schema<PresentationDocument>(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, default: null },
    image: { type: PresentationImageSchema, default: null },
    status: {
      type: String,
      enum: ["draft", "in_progress", "finished"],
      default: "draft",
    },
    period: { type: PresentationPeriodSchema, default: null },
    creatorId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    participants: { type: [PresentationParticipantSchema], default: [] },
    projectIds: [{ type: Schema.Types.ObjectId, ref: "PresentationProject", default: [] }],
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
    awardsPublishedAt: { type: Date, default: null },
    settings: { type: PresentationSettingsSchema, default: () => ({}) },
    // Modo "um projeto por vez": o projeto da vez e os que já tiveram vez (ficam abertos para terminar).
    currentProjectId: { type: Schema.Types.ObjectId, ref: "PresentationProject", default: null },
    presentedProjectIds: { type: [Schema.Types.ObjectId], ref: "PresentationProject", default: [] },
  },
  { timestamps: true },
);

PresentationSchema.plugin(lifecyclePlugin);
PresentationSchema.plugin(auditPlugin);

PresentationSchema.index({ creatorId: 1, status: 1 });
PresentationSchema.index({ "participants.userId": 1 });

export const PresentationModel: Model<PresentationDocument> = model<PresentationDocument>(
  "Presentation",
  PresentationSchema,
);
