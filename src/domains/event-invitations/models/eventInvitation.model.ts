import mongoose, { Schema, Model } from "mongoose";
import { EventInvitationType } from "../types/eventInvitation.types";

/**
 * Sem status — existência = pending. Deletado ao resolver/cancelar/expirar,
 * nunca fica como histórico navegável (RDN 1.4).
 */
export interface EventInvitationDocument {
  _id: mongoose.Types.ObjectId;
  eventId: mongoose.Types.ObjectId;
  type: EventInvitationType;
  requesterId: mongoose.Types.ObjectId;
  /** Só existe em entry_invite. Ausente em entry_request — resolvido em
   *  event.organizerIds no momento da ação, nunca gravado. */
  targetId?: mongoose.Types.ObjectId | null;
  expiresAt: Date;
  createdAt: Date;
}

const EventInvitationSchema = new Schema<EventInvitationDocument>(
  {
    eventId: { type: Schema.Types.ObjectId, ref: "Academic_Event", required: true },
    type: { type: String, enum: ["entry_request", "entry_invite"], required: true },
    requesterId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    targetId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// No máximo um entry_invite pendente por (evento, alvo).
EventInvitationSchema.index(
  { eventId: 1, type: 1, targetId: 1 },
  { unique: true, partialFilterExpression: { type: "entry_invite" } }
);
// No máximo um entry_request pendente por (evento, solicitante).
EventInvitationSchema.index(
  { eventId: 1, type: 1, requesterId: 1 },
  { unique: true, partialFilterExpression: { type: "entry_request" } }
);
EventInvitationSchema.index({ expiresAt: 1 });

export const EventInvitationModel: Model<EventInvitationDocument> =
  mongoose.model<EventInvitationDocument>("EventInvitation", EventInvitationSchema);
