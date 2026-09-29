import { Schema, Types } from "mongoose";

/**
 * Campos base compartilhados por todo template (TemplateDiscipline,
 * FormTemplate) — RDN de Templates, seção 4.1. isArchived/archivedAt/
 * archivedBy continuam vindo de lifecyclePlugin (já aplicado nos schemas que
 * usam este plugin); createdAt/updatedAt de timestamps:true;
 * createdBy/updatedBy de auditPlugin.
 */
export function generalTemplatePlugin(schema: Schema) {
  schema.add({
    ownerId: { type: Types.ObjectId, ref: "User", default: null },
    visibility: {
      type: String,
      enum: ["personal", "shared", "global"],
      default: "personal",
    },
    isEditableByOthers: { type: Boolean, default: false },
    tags: { type: [String], default: [] },
    usageCount: { type: Number, default: 0 },
    lastUsedAt: { type: Date, default: null },
  });

  schema.index({ ownerId: 1 });
  schema.index({ visibility: 1 });
}
