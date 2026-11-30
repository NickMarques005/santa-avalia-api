import { Model, Schema, model } from "mongoose";
import {
  FormAssignmentDocument,
  IFormAssignedEvaluator,
} from "@domains/formAssignments/models/formAssignment.model.types";
import { auditPlugin } from "@resources/database/mongo/plugins/audit.plugin";

const formAssignedEvaluatorSchema = new Schema<IFormAssignedEvaluator>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true },
    avatarUrl: { type: String, default: null },
    role: { type: String, required: true },
    scheduledAt: { type: Date, default: null },
    consolidationWeight: { type: Number, default: null },
  },
  { _id: false },
);

const formAssignmentSchema = new Schema<FormAssignmentDocument>(
  {
    formId: { type: Schema.Types.ObjectId, ref: "Form", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    eventId: { type: Schema.Types.ObjectId, ref: "Academic_Event", required: true },
    gradedEvaluators: { type: [formAssignedEvaluatorSchema], default: [] },
    accessMode: {
      type: String,
      enum: ["restricted", "open"],
      default: "restricted",
    },
    // Teto de avaliadores (designados + auto-adicionados) quando accessMode = "open".
    openEvaluatorsLimit: { type: Number, default: 10, min: 1 },
    // Vagas encerradas (só accessMode "open"): bloqueia novos claims; encerrar exige ≥1 avaliação concluída.
    openClosedAt: { type: Date, default: null },
    openClosedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    // Quando false, a sessão designada a este vínculo (se houver) é só
    // informativa/visual — avaliação liberada em qualquer momento do
    // período do evento, não só na janela da sessão.
    restrictedToSessionPeriod: { type: Boolean, default: true },
    // Vive aqui, não em Form — conferido em code review, não duplicado lá.
    relativeWeight: { type: Number, default: null },
  },
  { timestamps: true },
);

// Sem lifecycle plugin — delete é sempre hard-delete direto.
formAssignmentSchema.plugin(auditPlugin);

formAssignmentSchema.index({ eventId: 1 });
formAssignmentSchema.index({ projectId: 1 });
formAssignmentSchema.index({ formId: 1 });
// Na prática só existe 1 FormAssignment por par form×projeto (reaproveitamento
// é sempre cópia) — índice único reforça isso em vez de só confiar em convenção.
formAssignmentSchema.index({ formId: 1, projectId: 1 }, { unique: true });

export const FormAssignmentModel: Model<FormAssignmentDocument> = model<FormAssignmentDocument>(
  "Form_Assignment",
  formAssignmentSchema,
);
