import { Schema, Types } from "mongoose";

export function lifecyclePlugin(schema: Schema) {
  schema.add({
    // Soft-delete
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Types.ObjectId, ref: "User", default: null },

    // Arquivamento
    isArchived: { type: Boolean, default: false },
    archivedAt: { type: Date, default: null },
    archivedBy: { type: Types.ObjectId, ref: "User", default: null },

    // Disponibilidade
    isActive: { type: Boolean, default: true },
  });

  // indexes
  schema.index({ isDeleted: 1 });
  schema.index({ isArchived: 1 });
  schema.index({ isActive: 1 });
}