import { Types } from "mongoose";
import { AuditableDocument } from "./audit.types";

/** Cronômetro de uma avaliação (evento: "Tempo por avaliação"; apresentação: "Tempo por projeto"). Rodando desde
 * `runningSince`; pausado/encerrado = só `accumulatedMs`. */
export interface IEvaluationTimer {
    runningSince?: Date | null;
    accumulatedMs?: number;
    updatedById?: Types.ObjectId | null;
    updatedByName?: string | null;
    updatedAt?: Date | null;
}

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

/**
 * FONTE ÚNICA dos agrupamentos de status — não crie listas soltas de status em outros arquivos.
 *
 * - terminal (resolvida): nada mais a fazer — enviada, grupo não compareceu ou não avaliada (fechada no encerramento).
 *   É o "pendente ou não?" do evento em andamento.
 * - realizada (done): o avaliador cumpriu a parte dele — enviada (com nota) ou grupo não compareceu (sem nota).
 *   É o "faltou avaliação?" do pós-evento (progresso, cobertura do projeto, participação). `not_evaluated` NÃO é
 *   realizada: é a avaliação que de fato não aconteceu.
 * - sem nota: terminais que não carregam nota.
 *
 * Nota, média, ranking e consolidação continuam só com `completed` (e não descartada) — nada aqui muda nota.
 */
export const EVALUATION_TERMINAL_STATUSES: EvaluationStatus[] = ["completed", "not_evaluated", "no_show"];
export const EVALUATION_DONE_STATUSES: EvaluationStatus[] = ["completed", "no_show"];
export const EVALUATION_NO_GRADE_STATUSES: EvaluationStatus[] = ["no_show", "not_evaluated"];

export const isEvaluationTerminal = (status: EvaluationStatus | null | undefined): boolean =>
    !!status && EVALUATION_TERMINAL_STATUSES.includes(status);
export const isEvaluationDone = (status: EvaluationStatus | null | undefined): boolean =>
    !!status && EVALUATION_DONE_STATUSES.includes(status);

/**
 * Avaliação que já carrega trabalho do avaliador (respostas em andamento ou enviadas) —
 * é o que impede despublicar evento/projeto sem override de emergência (Fase 1.F).
 */
export const EVALUATION_STARTED_STATUSES: EvaluationStatus[] = ["in_progress", "completed"];

/**
 * Origem do bloqueio de respostas: o organizador (`manual`), a pausa de uma revisão do formulário (`form_revision`) ou
 * o projeto retirado do evento em andamento pela emergência (`project_unpublished` — liberado ao republicar).
 */
export type EvaluationLockReason = "manual" | "form_revision" | "project_unpublished";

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

/** Avaliador externo (magic link): identidade vem do convite, sem conta. */
export interface IExternalEvaluator {
    inviteId: Types.ObjectId;
    name: string;
    email: string;
}

export interface IEvaluation {
    contextType: EvaluationContextType;
    /** Obrigatório se contextType === "event" — validado no DTO (XOR com presentationId). */
    eventId?: Types.ObjectId | null;
    /** Obrigatório se contextType === "presentation" (Fase C). */
    presentationId?: Types.ObjectId | null;
    /** Cronômetro do avaliador, iniciado na tela de avaliar (evento e apresentação). */
    timer?: IEvaluationTimer | null;
    formId: Types.ObjectId;
    /** Project (evento) OU PresentationProject (apresentação, Fase C). */
    projectId: Types.ObjectId;
    /** FormAssignment (evento) OU PresentationFormAssignment (apresentação, Fase C). */
    formAssignmentId: Types.ObjectId;
    /** Membro avaliador; `null` quando a avaliação é de um externo (`external`). Exatamente um dos dois. */
    evaluatorId: Types.ObjectId | null;
    external?: IExternalEvaluator | null;
    /** Avaliou por convite (magic link) com a própria conta: `evaluatorId` + origem do convite. */
    invite?: { inviteId: Types.ObjectId; name?: string | null } | null;
    answers: IEvaluationAnswer[];
    /** Arquivos das questões `file_upload` (as respostas apontam para estes pelo `id`). */
    attachments?: IEvaluationAttachment[];
    generalFeedback?: string;
    status: EvaluationStatus;
    /** Snapshot de FormAssignedEvaluator.scheduledAt na criação — só contexto Evento. */
    scheduledAt?: Date | null;
    lockedAt?: Date | null;
    lockedById?: Types.ObjectId | null;
    /** Quem marcou "não compareceu" e quando (gestão ou o próprio avaliador). */
    noShowById?: Types.ObjectId | null;
    noShowAt?: Date | null;
    /** Origem do bloqueio — ver `EvaluationLockReason`. */
    lockReason?: EvaluationLockReason | null;
    /** `Form.revision` vigente no último envio (auditoria/relatórios). */
    formRevision?: number | null;
    /** Questões adicionadas por revisão DEPOIS do envio: ficam fora da nota (renormalização). Zera num novo envio. */
    notApplicableQuestionIds?: string[];
    /** Descarte manual na consolidação (Fase B) — nunca automático. Só avaliação `completed`; fica fora de média/ranking/outlier. */
    discarded?: boolean;
    discardedAt?: Date | null;
    discardedById?: Types.ObjectId | null;
    /** Motivo interno do organizador — nunca exposto ao avaliador. */
    discardReason?: string | null;
    /** Comentário geral escondido do público pela gestão (a nota continua pública). */
    publicFeedbackHiddenAt?: Date | null;
    /** Última reabertura pelo organizador; o motivo (opcional) é visível ao avaliador. */
    reopenedAt?: Date | null;
    reopenReason?: string | null;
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
