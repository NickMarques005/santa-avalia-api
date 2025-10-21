import { TemplateDisciplineDocument } from "@app-types/models/template.model.types";
import { auditPlugin } from "@resources/database/mongo/plugins/audit.plugin";
import { lifecyclePlugin } from "@resources/database/mongo/plugins/lifycycle.plugin";
import mongoose, { Schema, Model } from "mongoose";

/**
 * TemplateDisciplineSchema
 * - 'schema' e 'metadata' são Schema.Types.Mixed para suportar payload arbitrário.
 * - usageCount e version para métricas / versionamento leve.
 * - plugins audit + lifecycle adicionam createdBy/updatedBy e campos de lifecycle.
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

    // estrutura arbitrária do template
    payloadSchema: { type: Schema.Types.Mixed, default: {} },

    tags: { type: [String], default: [] },
    usageCount: { type: Number, default: 0 },
    version: { type: Number, default: 1 },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

// plugins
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
  mongoose.model<TemplateDisciplineDocument>("Template_Discipline", TemplateDisciplineSchema);
