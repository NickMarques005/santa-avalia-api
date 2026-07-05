import { z } from "zod";
import { Types } from "mongoose";

export const InviteMemberDto = z.object({
  userId: z.string().refine((v) => Types.ObjectId.isValid(v), {
    message: "userId deve ser um ObjectId válido.",
  }),
});

export const RespondToInvitationDto = z.object({
  response: z.enum(["accepted", "rejected"]),
});

export type InviteMemberInput = z.infer<typeof InviteMemberDto>;
export type RespondToInvitationInput = z.infer<typeof RespondToInvitationDto>;
