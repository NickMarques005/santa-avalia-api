import { DisciplineDocument } from "@app-types/models/discipline.model";
import { auditPlugin } from "@resources/database/mongo/plugins/audit.plugin";
import { softDeletePlugin } from "@resources/database/mongo/plugins/lifycycle.plugin";
import { academicResponsibleSchema } from "@resources/database/mongo/schemas/academicResponsible.schema";
import mongoose, { Model, Schema } from "mongoose";

/**
 * DisciplineSchema
 *
 * - timestamps adicionam createdAt/updatedAt automaticamente
 * - plugin softDelete adiciona isDeleted/isActive + índices — Discipline de
 *   evento só tem delete, arquivamento é conceito exclusivo de Template
 *   (RDN de Disciplinas, bug de arquivamento indevido)
 * - plugin audit adiciona createdBy/updatedBy + índices
 */

const DisciplineSchema = new Schema<DisciplineDocument>(
  {
    name: { type: String, required: true },
    description: { type: String, default: "" },
    isTemplate: { type: Boolean, default: false },
    templateId: { type: String, default: null },
    templateSnapshot: { type: Schema.Types.Mixed, default: null }, // snapshot resumido do template para preservar histórico quando necessário
    eventId: { type: String, default: null },
    // Disciplina própria de uma apresentação — mesmo modelo do evento, outro dono (nunca os dois).
    presentationId: { type: String, default: null },
    image: {
      type: new Schema({ url: { type: String, required: true }, imageId: { type: String, default: null } }, { _id: false }),
      default: null,
    },
    // Informativo — não aciona nenhum comportamento (RDN de Disciplinas seção 3).
    academicResponsibles: { type: [academicResponsibleSchema], default: [] },
  },
  { timestamps: true },
);

// plugins
DisciplineSchema.plugin(softDeletePlugin);
DisciplineSchema.plugin(auditPlugin);

/**
 * Índices
 * - nome único por dono (evento ou apresentação), só entre não-deletadas — recriar depois de
 *   soft-deletar não colide. O filtro por `$type: "string"` evita que disciplinas sem evento
 *   (as de apresentação) colidam entre si pelo eventId null (migrate_presentation_disciplines.cjs).
 */
DisciplineSchema.index(
  { eventId: 1, name: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false, eventId: { $type: "string" } } },
);
DisciplineSchema.index(
  { presentationId: 1, name: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false, presentationId: { $type: "string" } } },
);

// índice para busca global por nome
DisciplineSchema.index({ name: 1 });

export const DisciplineModel: Model<DisciplineDocument> =
  mongoose.model<DisciplineDocument>("Discipline", DisciplineSchema);
