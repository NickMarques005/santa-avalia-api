// Tipagem compartilhada do sistema de Activity (feed de fatos imutáveis).
// Nesta etapa só EventActivity é persistido — AppActivity/UserActivity ficam
// para quando as respectivas fontes de eventos existirem no backend.

export type ActivitySeverity = "info" | "warning" | "critical";

export interface ActivityEntityBase {
  type: string;
  label?: string;
  avatarUrl?: string | null;
}

/** Snapshot de quem causou a atividade — nunca referência viva ao usuário. */
export interface ActivityActor {
  id: string;
  name: string;
  username?: string;
  avatarUrl?: string | null;
}

export interface ActivityBase {
  id: string;
  message: string;
  actor?: ActivityActor;
  severity: ActivitySeverity;
  createdAt: string;
  entity: ActivityEntityBase;
}

export type EventActivityKind =
  | "event-info-updated"
  | "event-archived"
  | "event-unarchived"
  | "event-deleted"
  | "project-created"
  | "project-updated"
  | "project-deleted"
  | "evaluation-completed"
  | "evaluation-locked"
  | "evaluation-unlocked"
  | "evaluation-reopened"
  | "evaluation-discarded"
  | "evaluation-discard-restored"
  | "evaluation-claimed"
  | "evaluation-released"
  | "evaluation-no-show"
  | "evaluation-no-show-undone"
  | "evaluation-started"
  | "external-evaluation-completed"
  | "external-invite-created"
  | "external-invite-revoked"
  | "external-invite-regenerated"
  | "form-created"
  | "form-updated"
  | "form-deleted"
  | "form-submitted"
  | "form-attached-to-project"
  | "form-detached-from-project"
  | "form-published"
  | "form-revised"
  | "form-unpublished"
  | "form-archived"
  | "form-restored"
  | "form-duplicated"
  | "form-builder-created"
  | "form-builder-updated"
  | "event-settings-updated"
  | "manage-user-added"
  | "manage-user-removed"
  | "manage-user-role-changed"
  | "organizer-assigned"
  | "organizer-unassigned"
  | "resource-uploaded"
  | "report-generated"
  | "task-created"
  | "task-completed"
  | "task-updated"
  | "task-blocked"
  | "task-deleted"
  | "discipline-created"
  | "discipline-updated"
  | "discipline-deleted"
  | "discipline-template-applied"
  | "form-assignment-created"
  | "form-assignment-updated"
  | "form-assignment-deleted"
  | "project-published"
  | "project-unpublished"
  | "project-emergency-unpublished"
  | "project-archived"
  | "project-unarchived"
  | "event-published"
  | "event-unpublished"
  | "event-emergency-unpublished"
  | "event-started"
  | "event-completed"
  | "event-cancelled"
  | "event-reopened"
  | "event-extended"
  | "event-results-published"
  | "event-results-unpublished"
  | "event-lifecycle-failed"
  | "event-all-evaluations-completed"
  | "open-assignment-closed"
  | "open-assignment-reopened"
  | "session-started"
  | "session-completed";

export type EventActivityScope =
  | "event-info"
  | "project"
  | "evaluation"
  | "manage-user"
  | "form-builder"
  | "form"
  | "event-settings"
  | "resource"
  | "report"
  | "default"
  | "task"
  | "discipline";

export interface EventActivityResources {
  projectId?: string;
  evaluationId?: string;
  disciplineId?: string;
  reportId?: string;
  formId?: string;
  formBuilderId?: string;
  resourceId?: string;
  taskId?: string;
}

export interface EventActivityEntity extends ActivityEntityBase {
  type: EventActivityScope;
}

/**
 * Formato reduzido de EventActivity usado no "Atividade recente" de detail
 * pages de recurso (Discipline/Project/Form) — mesmo shape já esperado pelo
 * frontend (ProjectActivityLogEntry/FormActivityLogEntry/DisciplineActivityLogEntry).
 */
export interface EventActivityLogEntry {
  id: string;
  message: string;
  actorName?: string;
  actorAvatarUrl?: string | null;
  createdAt: string;
}

/**
 * Multi-leitor. Não tem isRead — leitura é resolvida via ActivityLastSeen
 * (fora do escopo desta etapa), nunca armazenada aqui.
 */
export interface EventActivity extends ActivityBase {
  activityType: "event";
  kind: EventActivityKind;
  scope: EventActivityScope;
  eventId: string;
  resources?: EventActivityResources;
  entity: EventActivityEntity;
}

/**
 * severity-base por kind (RDN de Activity, seção "Escala de referência").
 * Preenchida sob demanda, só para os kinds com produtor implementado — a
 * tabela completa é pendência declarada no RDN, não deve ser adivinhada aqui.
 */
export const EVENT_ACTIVITY_SEVERITY_BASE: Partial<
  Record<EventActivityKind, ActivitySeverity>
> = {
  "event-info-updated": "info",
  "event-archived": "warning",
  "event-unarchived": "info",
  "event-deleted": "critical",
  "event-settings-updated": "warning",
  "manage-user-added": "info",
  "manage-user-removed": "warning",
  "organizer-assigned": "warning",
  "organizer-unassigned": "warning",
  "discipline-created": "info",
  "discipline-updated": "info",
  "discipline-deleted": "warning",
  "discipline-template-applied": "info",
  "project-published": "info",
  "project-unpublished": "warning",
  "project-emergency-unpublished": "critical",
  "event-published": "info",
  "event-unpublished": "warning",
  "event-emergency-unpublished": "critical",
  "event-started": "info",
  "event-completed": "info",
  "event-cancelled": "critical",
  "event-reopened": "info",
  "event-extended": "warning",
  "event-results-published": "info",
  "event-results-unpublished": "warning",
  "event-lifecycle-failed": "critical",
  "task-created": "info",
  "task-completed": "info",
  "task-updated": "info",
  "task-blocked": "warning",
  "task-deleted": "warning",
  "evaluation-completed": "info",
  "evaluation-locked": "warning",
  "evaluation-unlocked": "info",
  "evaluation-reopened": "warning",
  "evaluation-claimed": "info",
  "evaluation-released": "info",
  "evaluation-no-show": "warning",
  "evaluation-no-show-undone": "info",
  "evaluation-started": "info",
  "event-all-evaluations-completed": "info",
  "open-assignment-closed": "info",
  "open-assignment-reopened": "info",
  "session-started": "info",
  "session-completed": "info",
};

/**
 * Feed do evento EM ANDAMENTO (`GET /events/:id/activities?feed=live`): só o que acontece enquanto ele roda —
 * ciclo de vida, sessões e avaliações. Preparação (publicar, editar formulário, membros…) fica de fora.
 */
export const LIVE_FEED_ACTIVITY_KINDS: readonly EventActivityKind[] = [
  "event-started",
  "event-extended",
  "event-completed",
  "event-cancelled",
  "event-lifecycle-failed",
  "event-all-evaluations-completed",
  "open-assignment-closed",
  "open-assignment-reopened",
  "session-started",
  "session-completed",
  "evaluation-started",
  "evaluation-claimed",
  "evaluation-released",
  "evaluation-completed",
  "evaluation-no-show",
  "evaluation-no-show-undone",
  "evaluation-locked",
  "evaluation-unlocked",
  "evaluation-reopened",
  "evaluation-discarded",
  "evaluation-discard-restored",
  "external-evaluation-completed",
];

// =====================================================================
// AppActivity — sistema, sem ator humano. Broadcast: visível a qualquer
// usuário autenticado, não amarrada a um evento.
// =====================================================================

export type AppActivityKind =
  | "system-maintenance"
  | "system-update"
  | "system-announcement"
  | "system-alert";

export interface AppActivityEntity extends ActivityEntityBase {
  type: "system" | "notification";
}

/**
 * Multi-leitor (todo usuário autenticado). Sem `isRead` — resolvida a
 * Pendência 1 do RDN original: em vez de duplicar 1 documento por usuário,
 * a leitura usa o mesmo `ActivityLastSeen(scope:"global")` que já cobre o
 * feed de "minhas atividades", exatamente como recomendado no RDN.
 */
export interface AppActivity extends ActivityBase {
  activityType: "app";
  kind: AppActivityKind;
  entity: AppActivityEntity;
}

export const APP_ACTIVITY_SEVERITY_BASE: Record<AppActivityKind, ActivitySeverity> = {
  "system-maintenance": "warning",
  "system-update": "info",
  "system-announcement": "info",
  "system-alert": "critical",
};

// =====================================================================
// UserActivity — esfera pessoal, exatamente 1 dono/leitor (`userId`).
// =====================================================================

export type UserActivityKind =
  | "user-profile-updated"
  | "user-password-changed"
  | "user-notification-received"
  | "user-task-assigned"
  | "user-message-received";

export interface UserActivityEntity extends ActivityEntityBase {
  /** Notificações viram UserActivity tipada pelo domínio de origem (ver notification.processor); "notification" é o fallback. */
  type: "user" | "notification" | EventActivityScope;
}

/** 1 leitor só — `isRead` mora na própria atividade (sem contention, sem watermark). */
export interface UserActivity extends ActivityBase {
  activityType: "user";
  kind: UserActivityKind;
  userId: string;
  entity: UserActivityEntity;
  isRead: boolean;
}

export const USER_ACTIVITY_SEVERITY_BASE: Record<UserActivityKind, ActivitySeverity> = {
  "user-profile-updated": "info",
  "user-password-changed": "warning",
  "user-notification-received": "info",
  "user-task-assigned": "info",
  "user-message-received": "info",
};

// =====================================================================
// União discriminada + tipos de filtro compartilhados (feed "minhas atividades").
// =====================================================================

export type Activity = AppActivity | UserActivity | EventActivity;

/** `EventActivityScope` já inclui `"task"` — não duplicar aqui. */
export type ActivityEntityType = EventActivityScope | "system" | "notification" | "user";
