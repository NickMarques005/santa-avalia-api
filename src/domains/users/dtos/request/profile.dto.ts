import { z } from "zod";

/** Link opcional: vazio limpa o campo; senão precisa ser https e (quando informado) de um dos domínios aceitos. */
const optionalLink = (domains?: readonly string[]) =>
  z
    .string()
    .trim()
    .max(200)
    .refine(
      (value) => {
        if (value === "") return true;
        try {
          const url = new URL(value);
          if (url.protocol !== "https:") return false;
          return !domains || domains.some((d) => url.hostname === d || url.hostname.endsWith(`.${d}`));
        } catch {
          return false;
        }
      },
      { message: "Link inválido (use https e o endereço correto)." },
    );

export const ProfileAboutSchema = z
  .object({
    bio: z.string().trim().max(500),
    institution: z.string().trim().max(120),
    position: z.string().trim().max(120),
    lattesUrl: optionalLink(["lattes.cnpq.br"]),
    linkedinUrl: optionalLink(["linkedin.com"]),
    websiteUrl: optionalLink(),
  })
  .partial();

export const UpdateProfileSchema = z.object({
  about: ProfileAboutSchema.optional(),
  name: z.string().min(1).optional(),
  avatar: z.string().optional(),
  avatarId: z.string().nullable().optional(),
  isProfilePrivate: z.boolean().optional(),
});

export type RequestUpdateProfileDto = z.infer<typeof UpdateProfileSchema>;
