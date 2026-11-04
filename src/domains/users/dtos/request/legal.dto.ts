import { z } from "zod";

export const AcceptLegalSchema = z.object({
  termsVersion: z.string({ error: "Versão dos Termos não informada." }).min(1).max(20),
  privacyVersion: z.string({ error: "Versão da Política não informada." }).min(1).max(20),
});
