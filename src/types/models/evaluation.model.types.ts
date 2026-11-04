import { Types } from "mongoose";
import { AuditableDocument } from "./audit.types";

export type EvaluationContextType = "event" | "presentation";

/**
 * `scheduled`/`available` só fazem sentido no contexto Evento (janela de
 * EventSession) — Apresentação nasce sempre em `available` (Fase C).
 */
export const EVALUATION_STATUSES = [
    "scheduled",
    "available",
    "in_progress",
    "completed",
    "not_evaluated",
    "no_show",
] as const;
// `overdue` NUNCA é gravado (fora de EVALUATION_STATUSES/enum do Mongo): é só a visão derivada de uma avaliação não
// iniciada cuja sessão já terminou — ver `deriveEvaluationStatus`.
export type EvaluationStatus = (typeof EVALUATION_STATUSES)[number] | "overdue";

/** Status terminais — condição para abrir um novo round (RDN Tarefa 4, 4.2). */
export const EVALUATION_TERMINAL_STATUSES: EvaluationStatus[] = ["completed", "not_evaluated", "no_show"];

/**
 * Avaliação que já carrega trabalho do avaliador (respostas em andamento ou enviadas) —
 * é o que impede despublicar evento/projeto sem override de emergência (Fase 1.F).
 */
export const EVALUATION_STARTED_STATUSES: EvaluationStatus[] = ["in_progress", "completed"];

/** Avaliação ainda sem nenhum trabalho do avaliador — descartável sem perda (é recriada por `createEvaluationsForProject`/`bulkCreateEvaluationsForEvent`). */
export const EVALUATION_PENDING_STATUSES: EvaluationStatus[] = ["scheduled", "available"];

/**
 * Espelha `QuestionResponseValue` do frontend (form.response.types.ts) — só
 * o valor fornecido pelo avaliador, sem metadado de pontuação.
 */
export type QuestionResponseValue =
    | string
    | number
    | boolean
    | string[]
    | Record<string, string> // grid: linha -> coluna única selecionada
    | Record<string, string[]> // grid: linha -> colunas múltiplas selecionadas
    | null
    | undefined;

/** Seleção de rubrica feita pelo avaliador numa questão manual (scoringType: "manual"). */
export interface IRubricResponseData {
    selectedLevelId: string;
    levelLabel: string;
    points: number;
    justification?: string;
}

/**
 * Dados de pontuação de UMA questão — paralelo à resposta em si, nunca
 * misturado nela (mesma separação usada no frontend: responses vs. scoringData).
 */
export interface IQuestionScoringData {
    questionId: string;
    /** Preenchido quando a questão usa rubrica. */
    rubric?: IRubricResponseData;
    /** Pontuação manual direta, sem rubrica. */
    manualScore?: {
        points: number;
        justification?: string;
    };
}

export interface IEvaluationAnswer {
    questionId: string;
    sectionId: string;
    /** FormQuestionType do domínio forms — string aqui pra não acoplar os dois módulos. */
    questionType: string;
    answer: QuestionResponseValue;
    /** Sem isto, finalGrade não é calculável em questão manual/rubrica. */
    scoringData?: IQuestionScoringData;
    notes?: string;
}

/**
 * Registro de um arquivo enviado numa questão `file_upload`. A resposta guarda só o `id` (nunca nome/tipo vindos do
 * cliente); o objeto no storage privado tem chave derivada (`evaluationAttachmentKey`), por isso não há `key` aqui.
 */
export interface IEvaluationAttachment {
    id: string;
    questionId: string;
    /** Nome original já sanitizado — só exibição/download, nunca usado em caminho. */
    name: string;
    size: number;
    /** Sempre um tipo da lista fixa (`ATTACHMENT_MIME_TYPES`), conferido pelos magic bytes no upload. */
    mimeType: string;
    uploadedAt: Date;
}

export const EVALUATION_GRADE_SOURCES = ["calculated", "manual"] as const;
export type EvaluationGradeSource = (typeof EVALUATION_GRADE_SOURCES)[number];

export interface IEvaluation {
    contextType: EvaluationContextType;
    /** Obrigatório se contextType === "event" — validado no DTO (XOR com presentationId). */
    eventId?: Types.ObjectId | null;
    /** Obrigatório se contextType === "presentation" (Fase C). */
    presentationId?: Types.ObjectId | null;
    formId: Types.ObjectId;
    /** Project (evento) OU PresentationProject (apresentação, Fase C). */
    projectId: Types.ObjectId;
    /** FormAssignment (evento) OU PresentationFormAssignment (apresentação, Fase C). */
    formAssignmentId: Types.ObjectId;
    evaluatorId: Types.ObjectId;
    round: number;
    answers: IEvaluationAnswer[];
    /** Arquivos das questões `file_upload` (as respostas apontam para estes pelo `id`). */
    attachments?: IEvaluationAttachment[];
    generalFeedback?: string;
    status: EvaluationStatus;
    /** Snapshot de FormAssignedEvaluator.scheduledAt na criação — só contexto Evento. */
    scheduledAt?: Date | null;
    lockedAt?: Date | null;
    lockedById?: Types.ObjectId | null;
    /** Descarte manual na consolidação (Fase B) — nunca automático. Só avaliação `completed`; fica fora de média/ranking/outlier. */
    discarded?: boolean;
    discardedAt?: Date | null;
    discardedById?: Types.ObjectId | null;
    /** Motivo interno do organizador — nunca exposto ao avaliador. */
    discardReason?: string | null;
    /** Marcadores internos dos avisos ao avaliador (#15 sessão abriu / #16 lembrete de pendências) — ver `evaluationReminders.service`. */
    availableNotifiedAt?: Date | null;
    pendingReminderSentAt?: Date | null;
    /** O avaliador começou (1º autosave/envio) DEPOIS que a sessão do vínculo terminou — vira "enviada com atraso". */
    startedLate?: boolean;
    /** Quando foi enviada (`completed`); `null` se não enviada/reaberta. Legadas sem o campo: usar `updatedAt`. */
    submittedAt?: Date | null;
    /** Nota final na escala do formulário. `null` = sem nota (formulário sem pontuação nem nota manual) — NUNCA 0 por ausência. */
    finalGrade?: number | null;
    /** Snapshot (0–100) de `finalGrade` na escala vigente no envio — é o que a consolidação lê (a escala do form pode mudar depois). */
    finalPercentage?: number | null;
    /** Quem produziu a nota; `null` quando não há nota. Limpos juntos com `finalGrade` ao reabrir. */
    gradeSource?: EvaluationGradeSource | null;
    createdAt?: Date;
    updatedAt?: Date;
}

export type EvaluationDocument = AuditableDocument<IEvaluation>;
