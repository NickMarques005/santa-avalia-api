import { z } from "zod";
import { APP_ROLE_KEYS } from "@app-types/user/role.types";

const roles = z.array(z.enum(APP_ROLE_KEYS)).max(APP_ROLE_KEYS.length);

export const UpdateAccessPolicyDto = z.object({
  extraDomains: z
    .array(
      z
        .string()
        .trim()
        .toLowerCase()
        .transform((d) => d.replace(/^@+/, ""))
        .pipe(z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/, "Domínio inválido.").max(120)),
    )
    .max(20),
  signUpRequired: roles,
  signInRequired: roles,
  approvalRequired: roles,
});

export type UpdateAccessPolicyInput = z.infer<typeof UpdateAccessPolicyDto>;
