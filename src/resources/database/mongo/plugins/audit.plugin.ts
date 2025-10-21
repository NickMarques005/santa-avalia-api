import { Schema, Types } from "mongoose";

/**
 * Adiciona campos createdBy / updatedBy ao schema.
 * Não altera timestamps — assume que timestamps: true está habilitado no schema.
 */
export function auditPlugin(schema: Schema) {
  schema.add({
    createdBy: { type: Types.ObjectId, ref: "User", default: null },
    updatedBy: { type: Types.ObjectId, ref: "User", default: null },
  });

  // index opcional
  schema.index({ createdBy: 1 });
  schema.index({ updatedBy: 1 });
}