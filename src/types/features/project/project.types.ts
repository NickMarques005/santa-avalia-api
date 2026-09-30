import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";
import { WithAudit } from "../../audit/audit.types";

/**
 * Ciclo de vida do projeto no dia do evento — sempre derivado do agregado de
 * Evaluation vinculadas a ele, nunca setado manualmente (nem no
 * create/update de Project). Até a Tarefa 4 (Evaluation) existir de verdade,
 * o valor persistido fica em "scheduled" por padrão — ver
 * `computeProjectStatus` em project.service.ts.
 *
 *   scheduled     → nenhuma Evaluation iniciada, dentro do prazo
 *   in_progress   → ao menos 1 Evaluation "in_progress" agora
 *   incomplete    → 0 < completed < N
 *   presented     → completed === N
 *   not_presented → prazo passou e nenhuma Evaluation foi iniciada
 */
export type ProjectStatus =
  | "scheduled"
  | "in_progress"
  | "incomplete"
  | "presented"
  | "not_presented";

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
   * definição real de "Agendado" hoje — independente de `status`, que
   * continua um stub até `Evaluation` existir (ver `computeProjectStatus`).
   * Ver `listProjectsService`/`FormAssignmentRepository.findScheduledProjectIdsByEvent`.
   */
  isScheduled?: boolean;

  /**
   * Computado na leitura (nunca persistido): o projeto tem avaliação (não descartada) em andamento,
   * pausada ou concluída (`EVALUATION_STARTED_STATUSES`). Nesse caso o projeto não pode ser excluído
   * (só arquivado) e despublicar exige o override de emergência — o front usa pra bloquear com motivo.
   */
  hasStartedEvaluations?: boolean;
}

/** Projeto com audit (createdAt/updatedAt) */
export type Project = WithAudit<WithLifecycle<ProjectBase>>;
