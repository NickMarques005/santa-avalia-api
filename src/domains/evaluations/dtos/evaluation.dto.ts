import { z } from "zod";
import { Types } from "mongoose";

const objectIdField = z.string().refine((v) => Types.ObjectId.isValid(v), {
    message: "ID inválido",
});

/**
 * Espelha `QuestionResponseValue` do frontend (form.response.types.ts) — só
 * o valor bruto fornecido pelo avaliador. Os dois `record(...)` (grid de
 * escolha única/múltipla) ficam como membros separados da union — não
 * mesclados num único `record(string, string|string[])` — pra bater 1:1 com
 * o tipo TS de `QuestionResponseValue` (evaluation.model.types.ts).
 */
const QuestionResponseValueDto = z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.array(z.string()),
    z.record(z.string(), z.string()),
    z.record(z.string(), z.array(z.string())),
    z.null(),
]);

const RubricResponseDataDto = z.object({
    selectedLevelId: z.string(),
    levelLabel: z.string(),
    points: z.number(),
    justification: z.string().optional(),
});

const QuestionScoringDataDto = z.object({
    questionId: z.string(),
    rubric: RubricResponseDataDto.optional(),
    manualScore: z
        .object({
            points: z.number(),
            justification: z.string().optional(),
        })
        .optional(),
});

export const EvaluationAnswerDto = z.object({
    questionId: z.string(),
    sectionId: z.string(),
    questionType: z.string(),
    // Não `.optional()` — a chave é obrigatória (mesmo que o valor seja
    // `null`), pra bater com `IEvaluationAnswer.answer` (obrigatório no tipo,
    // que já inclui `null`/`undefined` na própria union de valor).
    answer: QuestionResponseValueDto,
    scoringData: QuestionScoringDataDto.optional(),
    notes: z.string().optional(),
});

export const GENERAL_FEEDBACK_MAX_LENGTH = 2000;
const generalFeedbackField = z
    .string()
    .max(GENERAL_FEEDBACK_MAX_LENGTH, `O comentário geral deve ter no máximo ${GENERAL_FEEDBACK_MAX_LENGTH} caracteres.`);

/**
 * `Form.revision` que o cliente está respondendo. Se o form foi revisado nesse meio-tempo o servidor responde 409
 * `FORM_REVISION_CHANGED` e o cliente recarrega o form (mantendo as respostas). Ausente = cliente antigo, sem checagem.
 */
const formRevisionField = z.number().int().min(0).optional();

/** Autosave incremental — PATCH /events/:eventId/evaluations/:id. */
export const UpdateEvaluationAnswersDto = z
    .object({
        answers: z.array(EvaluationAnswerDto).optional(),
        generalFeedback: generalFeedbackField.optional(),
        formRevision: formRevisionField,
    })
    .refine((data) => data.answers !== undefined || data.generalFeedback !== undefined, {
        message: "Nenhum campo para atualizar.",
    });

/** Submit final — reaproveita o mesmo shape do autosave (o cliente sempre manda o snapshot completo). */
export const SubmitEvaluationDto = z.object({
    answers: z.array(EvaluationAnswerDto).optional().default([]),
    generalFeedback: generalFeedbackField.optional(),
    // Só vale no modo de nota manual (`requireManualFinalGrade`); nos demais é ignorada pelo servidor.
    // O teto (`maxScore`) é validado no service, que conhece o formulário.
    finalGrade: z.number().finite().min(0).optional(),
    formRevision: formRevisionField,
});

/** Descartar da consolidação — motivo opcional, interno ao organizador. */
export const DiscardEvaluationDto = z
    .object({ reason: z.string().trim().max(500, "O motivo deve ter no máximo 500 caracteres.").optional() })
    .optional()
    .default({});

/** Motivo da reabertura — vai ao avaliador (notificação + aviso na tela de avaliar); só vale quando o unlock reabre. */
export const UnlockEvaluationDto = DiscardEvaluationDto;

export const PublicFeedbackVisibilityDto = z.object({ hidden: z.boolean() });

export type EvaluationAnswerInput = z.infer<typeof EvaluationAnswerDto>;
export type UpdateEvaluationAnswersInput = z.infer<typeof UpdateEvaluationAnswersDto>;
export type SubmitEvaluationInput = z.infer<typeof SubmitEvaluationDto>;

export { objectIdField };
