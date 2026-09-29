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
 * - partial index para garantir unicidade por evento apenas em documentos não-deleted.
 *   Isso evita colisões quando alguém soft-deleta e outra pessoa recria com o mesmo nome.
 */
DisciplineSchema.index(
  { eventId: 1, name: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } },
);

// índice para busca global por nome
DisciplineSchema.index({ name: 1 });

export const DisciplineModel: Model<DisciplineDocument> =
  mongoose.model<DisciplineDocument>("Discipline", DisciplineSchema);
