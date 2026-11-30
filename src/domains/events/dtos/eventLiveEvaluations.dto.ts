import type { EvaluationTimerView } from "@domains/evaluations/utils/evaluationTimer.helper";
import { EvaluationContextType, EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";
import { EventLiveOccurrence } from "./eventLive.dto";
import type { LiveProjectGroupMember } from "./eventLiveProjects.dto";

/**
 * Contrato das listagens de avaliação do live. Espelha `OccurrenceEvaluationGroup` e filhos do front
 * (`features/events/types/event.live.evaluation.types.ts`), com UMA diferença deliberada: a avaliação aqui é um
 * RESUMO (`LiveEvaluationSummary`) — andamento, nunca respostas, comentário ou nota.
 */

export type LiveTemporalState = "ended" | "active" | "future";

export interface LiveEvaluationSummary {
  id: string;
  contextType: EvaluationContextType;
  eventId: string | null;
  formId: string;
  projectId: string;
  formAssignmentId: string;
  /** Id do User, ou `external:<inviteId>` para avaliador externo (magic link). */
  evaluatorId: string;
  /** Avaliador externo: nome do convite (sem e-mail aqui). */
  externalName?: string | null;
  /** Avaliou por convite com a própria conta (bônus, fora de `gradedEvaluators`): nome da conta. */
  invitedName?: string | null;
  status: EvaluationStatus;
  scheduledAt: string | null;
  lockedAt: string | null;
  lockedById: string | null;
  /** `form_revision` = pausada por uma revisão do formulário (liberada ao publicá-la/descartá-la). */
  lockReason: "manual" | "form_revision" | "project_unpublished" | null;
  /** Iniciada depois do fim da sessão do vínculo (respondida com atraso). */
  startedLate: boolean;
  /** Descartada da consolidação (o motivo fica nos resultados). Continua `completed`. */
  discarded: boolean;
  /** Cronômetro do avaliador ("Tempo por avaliação"), já calculado. */
  timer: EvaluationTimerView | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface LiveAssignedEvaluator {
  userId: string;
  name: string;
  avatarUrl?: string;
  role: string;
  scheduledAt: string | null;
  /** Só para quem enxerga todos os avaliadores (configuração, não andamento). */
  consolidationWeight?: number | null;
  /** Avaliador externo (magic link): linha extra, fora de `gradedEvaluators`; sem avatar/perfil. */
  isExternal?: boolean;
  /** Avaliou por convite com a própria conta: linha extra como o externo, mas com perfil (`userId` real). */
  isInvited?: boolean;
}

export interface LiveFormAssignmentInfo {
  id: string;
  formId: string;
  projectId: string;
  eventId: string;
  gradedEvaluators: LiveAssignedEvaluator[];
  accessMode: "restricted" | "open";
  /** Só `open`: teto de avaliadores e quando as vagas foram encerradas (`null` = ainda aceitando). */
  openEvaluatorsLimit: number | null;
  openClosedAt: string | null;
  /** Só `open`: vagas já ocupadas — na visão restrita as linhas dos outros avaliadores não vêm, mas a lotação precisa vir. */
  openTakenCount: number | null;
  restrictedToSessionPeriod: boolean;
  relativeWeight: number | null;
  createdAt: string | null;
}

export interface LiveEvaluatorRow {
  evaluator: LiveAssignedEvaluator;
  /** Avaliação deste avaliador no vínculo; `null` = ainda não criada (evento não começou). */
  evaluation: LiveEvaluationSummary | null;
}

export interface LiveFormAssignmentGroup {
  formAssignment: LiveFormAssignmentInfo;
  formName: string;
  evaluators: LiveEvaluatorRow[];
  /** Status que mais pede atenção entre os avaliadores VISÍVEIS; sem nenhuma avaliação, `scheduled`. */
  aggregateStatus: EvaluationStatus;
}

export interface LiveDisciplineItem {
  id: string;
  name: string;
  description?: string;
  imageUrl?: string;
}

export interface LiveProjectGroup {
  projectId: string;
  projectName: string;
  projectImageUrl: string | null;
  projectDescription: string | null;
  /** Equipe do projeto (sem e-mail/RA) — alimenta o AvatarGroup do card da sessão. */
  groupMembers: LiveProjectGroupMember[];
  disciplines: LiveDisciplineItem[];
  formAssignments: LiveFormAssignmentGroup[];
}

export interface LiveEvaluationGroup {
  occurrence: EventLiveOccurrence;
  temporalState: LiveTemporalState;
  projects: LiveProjectGroup[];
  /** true = bucket sintético "sem sessão" (vínculos sem EventSession, sessionMode "free"). */
  isUnassigned: boolean;
}

export interface LiveEvaluationGroupsResponse {
  groups: LiveEvaluationGroup[];
  /** Bucket dos vínculos sem sessão; `null` quando não há nenhum. */
  unassigned: LiveEvaluationGroup | null;
}

/** Avaliação em andamento agora, já com nomes (sem N+1 no cliente). Online/ausente vem da presença, não daqui. */
export interface LiveActiveEvaluation {
  evaluationId: string;
  evaluator: { id: string; name: string; avatarUrl?: string };
  projectId: string;
  projectName: string;
  formAssignmentId: string;
  formName: string;
  lastActivityAt: string;
}
