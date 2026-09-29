import { z } from "zod";

/** Default 7 dias, máximo 30 dias (RDN Relatórios §10). */
export const CreateReportShareDto = z.object({
    expiresInDays: z.number().int().min(1).max(30).optional().default(7),
    maxAccesses: z.number().int().min(1).optional(),
});

export type CreateReportShareInput = z.infer<typeof CreateReportShareDto>;
