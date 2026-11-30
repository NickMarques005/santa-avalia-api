import { TemplateDisciplineDocument } from "@domains/templates/discipline/models/templateDiscipline.model.types";
import { auditPlugin } from "@resources/database/mongo/plugins/audit.plugin";
import { lifecyclePlugin } from "@resources/database/mongo/plugins/lifycycle.plugin";
import { generalTemplatePlugin } from "@domains/templates/shared/generalTemplate.plugin";
import { academicResponsibleSchema } from "@resources/database/mongo/schemas/academicResponsible.schema";
import mongoose, { Schema, Model } from "mongoose";

/**
 * TemplateDisciplineSchema
 * - Campos base (ownerId/visibility/isEditableByOthers/tags/usageCount/lastUsedAt)
 *   vêm de generalTemplatePlugin — compartilhados com Form_Template.
 * - plugins audit + lifecycle adicionam createdBy/updatedBy e campos de
 *   soft-delete/arquivamento.
 */
const TemplateDisciplineSchema = new Schema<TemplateDisciplineDocument>(
  {
    name: { type: String, required: true },
    description: { type: String, default: "" },

    templateType: {
      type: String,
      enum: ["discipline", "form", "report"],
      required: true,
      default: "discipline",
    },

    avatarUrl: { type: String, default: null },
    academicResponsibles: { type: [academicResponsibleSchema], default: [] },
  },
  { timestamps: true },
);

// plugins
TemplateDisciplineSchema.plugin(generalTemplatePlugin);
TemplateDisciplineSchema.plugin(lifecyclePlugin);
TemplateDisciplineSchema.plugin(auditPlugin);

/**
 * Índices
 */
TemplateDisciplineSchema.index({ name: 1 });
TemplateDisciplineSchema.index({ templateType: 1 });
// índice composto para consultas por tipo e estado
TemplateDisciplineSchema.index({ templateType: 1, isArchived: 1, isActive: 1 });

export const TemplateDisciplineModel: Model<TemplateDisciplineDocument> =
  mongoose.model<TemplateDisciplineDocument>(
    "Template_Discipline",
    TemplateDisciplineSchema,
  );
