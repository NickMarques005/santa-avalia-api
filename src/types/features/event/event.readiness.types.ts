import type { EventPublishSchedule } from "./event.socket.types";

export type EventReadinessSeverity = "blocker" | "warning";

/**
 * Códigos estáveis — o front mapeia código → rota de correção/ícone (ver `EVENT_READINESS_CODES`
 * em `features/events/types/event.readiness.types.ts`). Nunca renomear sem atualizar o front.
 */
export type EventReadinessCode =
  // blockers
  | "period_missing"
  | "period_invalid"
  | "period_ended"
  | "no_projects"
  | "project_without_form"
  | "form_not_published"
  | "project_not_published"
  | "weights_not_100"
  | "sessions_unassigned"
  // Sessão desatualizada (data/horário do período mudou) que ainda tem itens designados: a janela de
  // avaliação desses itens continua sendo a da sessão antiga.
  | "sessions_orphaned_assigned"
  // Horário marcado de um avaliador (FormAssignment.gradedEvaluators[].scheduledAt) fora da janela do vínculo:
  // da sessão designada, ou do período do evento quando não há sessão / a sessão é só informativa.
  | "evaluator_schedule_outside_session"
  | "evaluator_schedule_outside_period"
  | "no_evaluators"
  | "restricted_without_evaluator"
  // Avaliador integrante do grupo do projeto que avaliaria (conflito de interesse — Fase 4a-5).
  | "evaluator_is_project_member"
  // warnings
  | "sessions_orphaned"
  | "no_members"
  | "missing_description"
  | "missing_banner"
  | "registration_without_deadline"
  | "registration_deadline_after_event"
  | "registration_capacity_below_members"
  // Formulário vinculado que não produz nota (modo sem nota): não entra no resultado/ranking — só informa (Fase 4b-6).
  | "forms_without_grade";

/** Onde o organizador corrige o problema (o front traduz para uma rota da edição do evento). */
export type EventReadinessFixTarget =
  | "info"
  | "members"
  | "projects"
  | "forms"
  | "form_assignments"
  | "sessions"
  | "settings";

export interface EventReadinessItem {
  id: string;
  name: string;
  /** Detalhe curto por item (ex.: "soma 80"). */
  detail?: string;
}

export interface EventReadinessIssue {
  code: EventReadinessCode;
  severity: EventReadinessSeverity;
  message: string;
  meta: {
    fixTarget: EventReadinessFixTarget;
    /** Total de itens afetados (pode ser maior que `items.length`, que é truncado). */
    count?: number;
    items?: EventReadinessItem[];
  };
}

/** Contagens que dizem se um requisito já PODE ser avaliado — ausência de blocker não é "atendido" sem elas. */
export interface EventReadinessFacts {
  projectCount: number;
  /** Vínculos formulário×projeto dos projetos ativos. */
  assignmentCount: number;
  /** Sessões do evento (inclui desatualizadas); 0 enquanto o período não gera sessões. */
  sessionCount: number;
}

export interface EventPublishReadiness {
  canPublish: boolean;
  facts: EventReadinessFacts;
  issues: EventReadinessIssue[];
  /** Presente quando o período é válido o bastante para calcular a agenda (mesmo com outros blockers). */
  schedule: EventPublishSchedule | null;
  timezone: string;
  computedAt: string;
}
