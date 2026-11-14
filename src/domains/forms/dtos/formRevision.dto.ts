import { z } from "zod";
import { FormScoringDto, FormSettingsDto } from "./form.dto";

/** Abrir a revisão: pausar (bloquear respostas) as avaliações abertas do form enquanto edita é opcional. */
export const OpenFormRevisionDto = z.object({ pauseResponses: z.boolean().optional() }).optional().default({});

/** Pontuação/configurações do rascunho — as seções vêm pelo Yjs. */
export const UpdateFormRevisionDraftDto = z.object({
    scoring: FormScoringDto.optional(),
    settings: FormSettingsDto.optional(),
});

export const PublishFormRevisionDto = z
    .object({
        // Questões novas para quem já enviou: fora da nota (padrão) ou reabrir as avaliações enviadas.
        newQuestionsPolicy: z.enum(["not_applicable", "reopen"]).optional(),
        // Obrigatório quando a revisão remove perguntas que já têm respostas.
        confirmRemovals: z.boolean().optional(),
    })
    .optional()
    .default({});
