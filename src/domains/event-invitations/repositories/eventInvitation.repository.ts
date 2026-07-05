import { Types } from "mongoose";
import { EventInvitationModel, EventInvitationDocument } from "../models/eventInvitation.model";

export const createInvitation = async (data: Partial<EventInvitationDocument>) => {
  return EventInvitationModel.create(data);
};

export const findInvitationById = async (id: string | Types.ObjectId) => {
  return EventInvitationModel.findById(id).exec();
};

export const findPendingInvitationByTarget = async (
  eventId: Types.ObjectId,
  targetId: Types.ObjectId,
  type: "entry_request" | "entry_invite"
) => {
  return EventInvitationModel.findOne({ eventId, targetId, type, status: "pending" }).exec();
};

export const findPendingRequestByRequester = async (
  eventId: Types.ObjectId,
  requesterId: Types.ObjectId
) => {
  return EventInvitationModel.findOne({ eventId, requesterId, type: "entry_request", status: "pending" }).exec();
};

export const updateInvitationStatus = async (
  id: string | Types.ObjectId,
  status: "accepted" | "rejected" | "expired",
  respondedAt?: Date
) => {
  return EventInvitationModel.findByIdAndUpdate(
    id,
    { status, ...(respondedAt ? { respondedAt } : {}) },
    { new: true }
  ).exec();
};

export const expirePendingInvitations = async () => {
  return EventInvitationModel.updateMany(
    { status: "pending", expiresAt: { $lt: new Date() } },
    { status: "expired" }
  ).exec();
};
