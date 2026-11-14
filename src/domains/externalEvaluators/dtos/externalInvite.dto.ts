import { z } from "zod";
import { Types } from "mongoose";

const objectId = z.string().refine((v) => Types.ObjectId.isValid(v), { message: "ID inválido." });

export const CreateExternalInviteDto = z.object({
    name: z.string().trim().min(2, "Informe o nome.").max(120),
    email: z.string().trim().toLowerCase().email("E-mail inválido."),
    /** Vazio/ausente = todos os vínculos do contexto. */
    targets: z.array(z.object({ projectId: objectId, formId: objectId })).max(500).optional().default([]),
    /** Validade opcional; sem ela o link vale enquanto o contexto está em andamento. */
    expiresAt: z.coerce
        .date()
        .refine((d) => d.getTime() > Date.now(), { message: "A validade precisa ser no futuro." })
        .nullable()
        .optional(),
});

export type CreateExternalInviteInput = z.infer<typeof CreateExternalInviteDto>;
