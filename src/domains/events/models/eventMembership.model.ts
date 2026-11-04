import mongoose, { Schema, Model, Types } from "mongoose";

/**
 * Auditoria de vínculo (quando/como um usuário virou membro de um evento).
 * Coleção separada de `AcademicEvent.memberIds` (array plano de ObjectId,
 * consultado em ~10 lugares do domínio events) — mudar o shape desse array
 * pra subdocumentos quebraria todas essas queries. Aqui é só o dado de
 * auditoria, populado à parte quando a tela de membros precisa dele.
 */
export interface EventMembershipDocument {
  _id: Types.ObjectId;
  eventId: Types.ObjectId;
  userId: Types.ObjectId;
  joinedAt: Date;
  joinMethod: "entry_request" | "entry_invite" | "direct_add";
}

const EventMembershipSchema = new Schema<EventMembershipDocument>({
  eventId: { type: Schema.Types.ObjectId, ref: "Academic_Event", required: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  joinedAt: { type: Date, required: true, default: Date.now },
  joinMethod: {
    type: String,
    enum: ["entry_request", "entry_invite", "direct_add"],
    required: true,
  },
});

EventMembershipSchema.index({ eventId: 1, userId: 1 }, { unique: true });
// "Colaboradores recentes": varredura das entradas mais recentes por cursor (joinedAt, _id).
EventMembershipSchema.index({ joinedAt: -1, _id: -1 });

export const EventMembershipModel: Model<EventMembershipDocument> =
  mongoose.model<EventMembershipDocument>("Event_Membership", EventMembershipSchema);
