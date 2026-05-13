import { z } from "zod";

export const LinkProviderSchema = z.object({
  idToken: z.string().min(1, "idToken é obrigatório"),
});

export const UnlinkProviderSchema = z.object({
  providerId: z.string().min(1, "providerId é obrigatório"),
});

export type LinkProviderDto = z.infer<typeof LinkProviderSchema>;
export type UnlinkProviderDto = z.infer<typeof UnlinkProviderSchema>;
