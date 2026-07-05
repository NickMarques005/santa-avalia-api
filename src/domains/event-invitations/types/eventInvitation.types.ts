export type EventInvitationType = "entry_request" | "entry_invite";

export type EventInvitationStatus = "pending" | "accepted" | "rejected" | "expired";

export interface EventInvitation {
  id: string;
  eventId: string;
  type: EventInvitationType;
  status: EventInvitationStatus;
  /** entry_request: usuario que quer entrar | entry_invite: organizer que convida */
  requesterId: string;
  /** entry_request: organizer que vai aprovar | entry_invite: usuario convidado */
  targetId: string;
  expiresAt: Date;
  respondedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}
