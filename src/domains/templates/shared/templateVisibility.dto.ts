import { z } from "zod";

/**
 * Body de PATCH .../:id/visibility — só aceita transições pra frente
 * (personal→shared, qualquer→global). Voltar pra personal não faz parte do
 * RDN de Templates.
 */
export const TemplateVisibilityDto = z.object({
  visibility: z.enum(["shared", "global"]),
});

export type TemplateVisibilityInput = z.infer<typeof TemplateVisibilityDto>;
