import { WithAudit } from "@app-types/audit/audit.types";
import {
    EvaluationContextType,
    EvaluationGradeSource,
    EvaluationStatus,
    IEvaluationAnswer,
} from "@app-types/models/evaluation.model.types";

export interface EvaluationBase {
    id: string;
    contextType: EvaluationContextType;
    eventId?: string | null;
    presentationId?: string | null;
    formId: string;
    projectId: string;
    formAssignmentId: string;
    evaluatorId: string;
    round: number;
    answers: IEvaluationAnswer[];
    generalFeedback?: string;
    status: EvaluationStatus;
    scheduledAt?: string | null;
    lockedAt?: string | null;
    lockedById?: string | null;
    discarded?: boolean;
    discardedAt?: string | null;
    discardedById?: string | null;
    /** Só na visão de gestão — removido da visão do próprio avaliador (`toEvaluatorView`). */
    discardReason?: string | null;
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
export type EvaluationListItem = Evaluation & {
    projectName: string | null;
    evaluatorName: string | null;
    formTitle: string | null;
};

/** 1 round agrupado — alimenta `GET .../rounds`. */
export interface EvaluationRoundSummary {
    round: number;
    total: number;
    completed: number;
    notEvaluated: number;
    noShow: number;
    pending: number; // scheduled + available + in_progress
    isCurrent: boolean;
}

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
