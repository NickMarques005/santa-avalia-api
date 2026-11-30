import mongoose, { Model, Schema } from "mongoose";
import { SavedEventDocument } from "@domains/events/models/savedEvent.model.types";

/**
 * SavedEvent — lista pessoal de "quero encontrar isso de novo depois".
 * Sem soft delete (delete é sempre físico — remover é reversível salvando de
 * novo) e sem createdBy/updatedBy próprios (createdBy seria sempre igual a
 * userId). timestamps: true já dá createdAt ("salvos recentemente").
 */
const SavedEventSchema = new Schema<SavedEventDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    eventId: { type: Schema.Types.ObjectId, ref: "Academic_Event", required: true },
  },
  { timestamps: true },
);

// Garante idempotência na origem — evita duplicata mesmo sob corrida de requests.
SavedEventSchema.index({ userId: 1, eventId: 1 }, { unique: true });
// Suporta a listagem paginada "GET /events/saved" (userId + createdAt desc).
SavedEventSchema.index({ userId: 1, createdAt: -1 });

export const SavedEventModel: Model<SavedEventDocument> = mongoose.model<SavedEventDocument>(
  "SavedEvent",
  SavedEventSchema,
);
