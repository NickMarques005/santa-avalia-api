import { z } from "zod";
import { Types } from "mongoose";

export const CreateEntryInviteDto = z.object({
  userId: z.string().refine((v) => Types.ObjectId.isValid(v), {
    message: "userId deve ser um ObjectId válido.",
  }),
});

export const ListInvitationsQuerySchema = z.object({
  type: z.enum(["entry_request", "entry_invite"]).optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().default(20),
});

export type CreateEntryInviteInput = z.infer<typeof CreateEntryInviteDto>;
export type ListInvitationsQueryInput = z.infer<typeof ListInvitationsQuerySchema>;

interface CompactInvitationUserResponse {
  id: string;
  name: string;
  avatar: string | null;
}

/** Item de GET /events/:id/invitations — requester/target denormalizados. */
export interface EventInvitationListItemResponse {
  id: string;
  eventId: string;
  type: "entry_request" | "entry_invite";
  requesterId: string;
  requester: CompactInvitationUserResponse | null;
  targetId: string | null;
  target: CompactInvitationUserResponse | null;
  createdAt: string;
  expiresAt: string;
}
