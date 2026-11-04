import { z } from "zod";

const ProviderIdSchema = z.enum(["password", "google.com", "microsoft.com"]);

export const LinkProviderSchema = z.object({
  idToken: z.string().min(1, "idToken é obrigatório"),
  providerId: ProviderIdSchema,
});

export const UnlinkProviderSchema = z.object({
  providerId: ProviderIdSchema,
});

export type LinkProviderDto = z.infer<typeof LinkProviderSchema>;
export type UnlinkProviderDto = z.infer<typeof UnlinkProviderSchema>;
