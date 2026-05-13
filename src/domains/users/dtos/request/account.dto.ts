import { z } from "zod";

export const UpdateUsernameSchema = z.object({
  username: z.string().min(1, "Username é obrigatório"),
});

export type RequestUpdateUsernameDto = z.infer<typeof UpdateUsernameSchema>;
