import { z } from "zod";

export const UpdateProfileSchema = z.object({
  name: z.string().min(1).optional(),
  avatar: z.string().optional(),
  avatarId: z.string().nullable().optional(),
});

export type RequestUpdateProfileDto = z.infer<typeof UpdateProfileSchema>;
