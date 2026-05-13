import { Types } from "mongoose";

export type EventInvitationStatus = "pending" | "accepted" | "declined" | "expired";

export interface IEventInvitation {
  eventId: Types.ObjectId;
  invitedUserId: Types.ObjectId;
  invitedById: Types.ObjectId;
  status: EventInvitationStatus;
  message?: string;
  expiresAt?: Date;
  respondedAt?: Date;
}
