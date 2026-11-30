import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";
import { WithAudit } from "../../audit/audit.types";

/**
 * Situação do projeto frente às avaliações — derivada na leitura do agregado de
 * Evaluation vinculadas a ele (ver `resolveProjectStatus`), nunca persistida.
 *
 *   scheduled     → nenhuma avaliação iniciada (evento ainda aberto)
 *   in_progress   → alguma avaliação iniciada ou concluída, faltam outras (evento aberto)
 *   evaluated     → todas as avaliações esperadas foram concluídas
 *   incomplete    → evento encerrado com só parte das avaliações concluídas
 *   not_evaluated → evento encerrado sem nenhuma avaliação concluída
 */
export type ProjectStatus =
  | "scheduled"
  | "in_progress"
  | "evaluated"
  | "incomplete"
  | "not_evaluated";

/**
 * Shape reduzido de Discipline embutido em Project (tags/chip em grid e
 * lista ao vivo — CurrentEventLiveProjectsPage, EditProjectGridCard). De
 * propósito: não é o objeto de Discipline completo (sem projectsCount,
 * evaluatorsCount etc, que exigiriam 1 query por disciplina) — só os campos
 * exibidos como tag. Populado sob demanda via `?include=compactDisciplines`
 * em `GET events/:eventId/projects` (ver `listProjectsService`).
 */
export interface CompactDisciplineLink {
  id: string;
  name: string;
  avatarUrl?: string | null;
  academicResponsibleName?: string | null;
}

/** Membro do grupo */
export interface ProjectGroupMember {
  id: string;
  name: string;
  email?: string | null;
  ra?: string | null;
  avatar?: string | null;
  avatarId?: string | null;
  isLeader?: boolean;
}

/** Campos básicos do projeto */
export interface ProjectBase {
  id: string;
  name: string;
  description?: string | null;
  image?: { url: string; imageId: string | null } | null;
  /** Computado na leitura a partir de `image.url` (ver withAvatarUrl) — nunca persistido. */
  avatarUrl?: string | null;
  groupMembers: ProjectGroupMember[];
  formIds: string[];
  eventId: string;
  disciplineIds?: string[];
  /** Só vem preenchido quando `?include=compactDisciplines` é pedido na listagem. */
  compactDisciplines?: CompactDisciplineLink[];
  totalGrade?: number | null;
  status?: ProjectStatus;
  submissionDate?: string | null;

  /**
   * Trava de edição — enquanto false, disciplinas/formulários (via
   * FormAssignment)/avaliadores podem ser livremente reestruturados. Quando
   * true, a configuração vira snapshot (RDN 3.3/3.6). Lógica de publicação
   * só é implementada na Fase 5 — aqui é só o campo.
   */
  isPublished: boolean;
  publishedAt?: string | null;

  /**
   * Computado na leitura (nunca persistido): `isPublished && tem ao menos 1
   * FormAssignment com sessão designada` (ProjectSessionAssignment). É a
   * definição de "Agendado" — independente de `status`, que acompanha o
   * andamento das avaliações.
   * Ver `listProjectsService`/`FormAssignmentRepository.findScheduledProjectIdsByEvent`.
   */
  isScheduled?: boolean;

  /**
   * Computado na leitura (nunca persistido): o projeto tem avaliação (não descartada) em andamento,
   * pausada ou concluída (`EVALUATION_STARTED_STATUSES`). Nesse caso o projeto não pode ser excluído
   * (só arquivado) e despublicar exige o override de emergência — o front usa pra bloquear com motivo.
   */
  hasStartedEvaluations?: boolean;

  /** Computado na leitura (listagem por evento): por que o projeto está "Em atenção". Vazio = sem pendência. */
  attentionReasons?: ProjectAttentionReason[];
}

export interface ProjectAttentionReason {
  code: "no-form" | "unpublished-form" | "restricted-no-evaluator";
  message: string;
}

/** Projeto com audit (createdAt/updatedAt) */
export type Project = WithAudit<WithLifecycle<ProjectBase>>;
