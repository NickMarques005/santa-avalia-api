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
  | "no_evaluators"
  | "restricted_without_evaluator"
  // warnings
  | "no_members"
  | "missing_description"
  | "missing_banner"
  | "registration_without_deadline";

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

export interface EventPublishReadiness {
  canPublish: boolean;
  issues: EventReadinessIssue[];
  /** Presente quando o período é válido o bastante para calcular a agenda (mesmo com outros blockers). */
  schedule: EventPublishSchedule | null;
  timezone: string;
  computedAt: string;
}
