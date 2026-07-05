import mongoose, { Schema, Model } from "mongoose";
import { EventInvitationType, EventInvitationStatus } from "../types/eventInvitation.types";

export interface EventInvitationDocument {
  _id: mongoose.Types.ObjectId;
  eventId: mongoose.Types.ObjectId;
  type: EventInvitationType;
  status: EventInvitationStatus;
  requesterId: mongoose.Types.ObjectId;
  targetId: mongoose.Types.ObjectId;
  expiresAt: Date;
  respondedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const EventInvitationSchema = new Schema<EventInvitationDocument>(
  {
    eventId: { type: Schema.Types.ObjectId, ref: "Academic_Event", required: true },
    type: { type: String, enum: ["entry_request", "entry_invite"], required: true },
    status: { type: String, enum: ["pending", "accepted", "rejected", "expired"], default: "pending" },
    requesterId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    targetId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    expiresAt: { type: Date, required: true },
    respondedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

EventInvitationSchema.index({ eventId: 1, status: 1 });
EventInvitationSchema.index({ targetId: 1, status: 1 });
EventInvitationSchema.index({ requesterId: 1 });
EventInvitationSchema.index({ expiresAt: 1 });

export const EventInvitationModel: Model<EventInvitationDocument> =
  mongoose.model<EventInvitationDocument>("EventInvitation", EventInvitationSchema);
