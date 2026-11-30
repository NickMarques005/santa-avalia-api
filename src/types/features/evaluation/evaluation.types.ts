import { WithAudit } from "@app-types/audit/audit.types";
import type { EvaluationTimerView } from "@domains/evaluations/utils/evaluationTimer.helper";
import {
    EvaluationContextType,
    EvaluationGradeSource,
    EvaluationStatus,
    IEvaluationAnswer,
} from "@domains/evaluations/models/evaluation.model.types";

export interface EvaluationAttachment {
    id: string;
    questionId: string;
    name: string;
    size: number;
    mimeType: string;
    uploadedAt: string;
}

export interface EvaluationBase {
    id: string;
    contextType: EvaluationContextType;
    eventId?: string | null;
    presentationId?: string | null;
    formId: string;
    projectId: string;
    formAssignmentId: string;
    /** `null` = avaliador externo (magic link) — ver `external`. */
    evaluatorId: string | null;
    external?: { inviteId: string; name: string; email: string } | null;
    answers: IEvaluationAnswer[];
    attachments?: EvaluationAttachment[];
    generalFeedback?: string;
    status: EvaluationStatus;
    scheduledAt?: string | null;
    lockedAt?: string | null;
    /** Cronômetro do avaliador, já calculado no instante da resposta (ver `toEvaluationTimerView`). */
    timer?: EvaluationTimerView | null;
    lockedById?: string | null;
    noShowById?: string | null;
    noShowAt?: string | null;
    lockReason?: "manual" | "form_revision" | "project_unpublished" | null;
    formRevision?: number | null;
    notApplicableQuestionIds?: string[];
    discarded?: boolean;
    discardedAt?: string | null;
    discardedById?: string | null;
    /** Só na visão de gestão — removido da visão do próprio avaliador (`toEvaluatorView`). */
    discardReason?: string | null;
    /** Comentário geral escondido do público pela gestão. */
    publicFeedbackHiddenAt?: string | null;
    /** Última reabertura pelo organizador; o motivo é visível ao avaliador. */
    reopenedAt?: string | null;
    reopenReason?: string | null;
    /** Iniciada depois do fim da sessão do vínculo (resposta atrasada). */
    startedLate?: boolean;
    /** Quando foi enviada; `null` se não enviada/reaberta. */
    submittedAt?: string | null;
    finalGrade?: number | null;
    finalPercentage?: number | null;
    gradeSource?: EvaluationGradeSource | null;
}

export type Evaluation = WithAudit<EvaluationBase>;

/**
 * Item das listagens (`GET /evaluations/mine`, `GET /events/:eventId/evaluations`):
 * a evaluation + nomes resolvidos em lote, pra UI (ex.: dropdown de origem do
 * painel de relatórios) não precisar de join no cliente. `null` = a entidade
 * referenciada não existe mais (projeto/usuário/form removido).
 */
export type EvaluationListItem = Omit<Evaluation, "answers"> & {
    projectName: string | null;
    projectImageUrl: string | null;
    evaluatorName: string | null;
    evaluatorAvatarUrl: string | null;
    /** Avaliador externo (magic link): sem avatar/perfil — a UI mostra o selo "Externo". */
    isExternalEvaluator: boolean;
    formTitle: string | null;
    /** Cor de tema do formulário (identidade visual do card); `null` = form removido ou sem tema. */
    formThemeColor: string | null;
    /** Miniatura do formulário (`Form.formSnapshot.url`); `null` = sem snapshot gerado. */
    formSnapshotUrl: string | null;
    /** Formulário com pontuação (`scoringMode: "enabled"`) — `false` = só coleta de respostas. */
    hasScoring: boolean;
    /** Só em avaliação de evento (`null` em apresentação). */
    eventName: string | null;
    /** Fim vigente do evento (o prorrogado, quando posterior) — base do prazo no front. */
    eventEndAt: string | null;
    /** A lista não leva as respostas: só quantas perguntas têm resposta e quantas o formulário tem. */
    answeredCount: number;
    questionsTotal: number;
};

/**
 * Resumo cross-evento/cross-contexto das avaliações do usuário logado —
 * alimenta `GET /evaluations/overview-summary` ("visão geral de
 * avaliações"), mesmo espírito de `TasksOverviewSummary`.
 */
export interface EvaluationsOverviewSummary {
    totalCount: number;
    pendingCount: number; // scheduled + available + in_progress
    completedCount: number;
    noShowCount: number;
    /** scheduledAt no passado e ainda não em status terminal. */
    overdueCount: number;
}
