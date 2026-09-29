import { Schema, Types } from "mongoose";

/**
 * Soft-delete + disponibilidade, sem arquivamento — para recursos onde
 * "archive" não é um conceito válido (ex: Discipline de evento, que só tem
 * delete; arquivamento é conceito exclusivo de Template).
 */
export function softDeletePlugin(schema: Schema) {
  schema.add({
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Types.ObjectId, ref: "User", default: null },

    isActive: { type: Boolean, default: true },
  });

  schema.index({ isDeleted: 1 });
  schema.index({ isActive: 1 });
}

export function lifecyclePlugin(schema: Schema) {
  softDeletePlugin(schema);

  schema.add({
    // Arquivamento
    isArchived: { type: Boolean, default: false },
    archivedAt: { type: Date, default: null },
    archivedBy: { type: Types.ObjectId, ref: "User", default: null },
  });

  schema.index({ isArchived: 1 });
}