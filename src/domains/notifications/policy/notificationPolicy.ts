import type {
  CategoryPreferences,
  NotificationCategory,
  NotificationChannel,
  NotificationPriority,
} from "@app-types/features/notification/notification.preferences.types";
import {
  NOTIFICATION_REQUIRES_ACTION,
  type NotificationGroup,
  type NotificationType,
} from "@app-types/features/notification/notification.types";

/**
 * Política central de notificações.
 *
 * Regras:
 * - `inApp` (inbox) é a fonte da verdade: toda push tem um registro in-app correspondente.
 * - `push` interrompe o usuário → só para o que é sensível ao tempo ou exige ação/resposta.
 * - `email` = registro formal/offline. Os templates continuam nos call sites; aqui só se decide o canal.
 * - As preferências do usuário só DESLIGAM canais dentro do que a política permite.
 */
export interface TriggerPolicy {
  category: NotificationCategory;
  priority: NotificationPriority;
  /** Canais que este gatilho PODE usar (antes das preferências do usuário). */
  channels: readonly NotificationChannel[];
  /** TTL do push em segundos — lembretes precisam de TTL curto para não chegar atrasados. */
  pushTtlSeconds?: number;
  /** true = usuário não pode desligar o in-app (segurança/conta). */
  inAppRequired?: boolean;
  /**
   * true = aviso do andamento de UM evento (painel "Notificações do Evento" do live): fica fora da lista e do contador
   * globais e não gera UserActivity — alto volume, interessa só enquanto o evento roda.
   */
  liveOnly?: boolean;
}

const IN_APP = ["inApp"] as const;
const IN_APP_PUSH = ["inApp", "push"] as const;
const IN_APP_PUSH_EMAIL = ["inApp", "push", "email"] as const;

export const NOTIFICATION_POLICY = {
  // ── Convites e solicitações de participação ──────────────────────────────
  event_invitation_received: { category: "invitation", priority: "P1", channels: IN_APP_PUSH_EMAIL },
  event_entry_request_received: { category: "invitation", priority: "P1", channels: IN_APP_PUSH_EMAIL },
  event_invitation_resolved: { category: "invitation", priority: "P1", channels: IN_APP_PUSH },
  event_member_added: { category: "invitation", priority: "P1", channels: IN_APP_PUSH },
  event_member_removed: { category: "invitation", priority: "P1", channels: IN_APP_PUSH },
  event_member_left: { category: "event", priority: "P2", channels: IN_APP },
  /** Fallback silencioso para notificações `event` sem gatilho explícito. */
  event_activity: { category: "event", priority: "P2", channels: IN_APP },

  // ── Ciclo de vida do evento (Fases 1–2) ──────────────────────────────────
  event_published: { category: "event", priority: "P2", channels: IN_APP },
  event_reminder_24h: { category: "event", priority: "P2", channels: ["inApp", "email"], pushTtlSeconds: 6 * 3600 },
  event_reminder_1h: { category: "event", priority: "P1", channels: IN_APP_PUSH, pushTtlSeconds: 3600 },
  event_started: { category: "event", priority: "P0", channels: IN_APP_PUSH, pushTtlSeconds: 3600 },
  /** Mesmo aviso "evento começou" para quem só acompanha (membros sem avaliação nem papel de organizador): só in-app. */
  event_started_info: { category: "event", priority: "P2", channels: IN_APP },
  /** A apresentação começou: participantes + criador (menos quem iniciou). Front mostra o PresentationStartedPopup. */
  presentation_started: { category: "event", priority: "P0", channels: IN_APP_PUSH, pushTtlSeconds: 3600 },
  /** A apresentação foi encerrada (resultados prontos): mesmo público; e-mail enviado pelo próprio serviço. */
  presentation_finished: { category: "results", priority: "P1", channels: IN_APP_PUSH_EMAIL },
  event_ending_soon: { category: "event", priority: "P0", channels: IN_APP_PUSH, pushTtlSeconds: 1800 },
  event_completed: { category: "event", priority: "P1", channels: IN_APP_PUSH },
  /** Estendido / encerrado antes / cancelado / despublicado / reagendado. */
  event_schedule_changed: { category: "event", priority: "P0", channels: IN_APP_PUSH_EMAIL },
  event_lifecycle_failed: { category: "event", priority: "P0", channels: ["inApp", "email"], inAppRequired: true },
  /** Andamento do evento (avaliador começou, não compareceu, todas concluídas, sessão começou/terminou) para quem gerencia: só no painel do evento. */
  live_event_update: { category: "event", priority: "P3", channels: IN_APP, liveOnly: true },
  /** Marco/fase do checklist do evento concluído: informativo, sem ação nem prazo — só in-app (o toast sai pelo front). */
  event_progress: { category: "event", priority: "P3", channels: IN_APP },

  // ── Avaliações ──────────────────────────────────────────────────
  evaluation_assigned: { category: "evaluation", priority: "P1", channels: IN_APP_PUSH },
  evaluation_available: { category: "evaluation", priority: "P1", channels: IN_APP_PUSH },
  evaluation_pending_reminder: { category: "evaluation", priority: "P1", channels: IN_APP_PUSH, pushTtlSeconds: 6 * 3600 },
  evaluation_reopened: { category: "evaluation", priority: "P1", channels: IN_APP_PUSH },
  /** Organização mudou o horário marcado do avaliador, ou o tirou do projeto, com o evento já em andamento. */
  evaluation_schedule_changed: { category: "evaluation", priority: "P1", channels: IN_APP_PUSH },
  evaluation_unassigned: { category: "evaluation", priority: "P1", channels: IN_APP_PUSH },
  /** P3: progresso agregado vai por socket; nunca push. */
  evaluation_submitted: { category: "evaluation", priority: "P3", channels: IN_APP },

  // ── Resultados e relatórios (Fases 6–7) ──────────────────────────────────
  results_published: { category: "results", priority: "P1", channels: IN_APP_PUSH_EMAIL },
  report_ready: { category: "results", priority: "P1", channels: IN_APP_PUSH },
  feedback_available: { category: "results", priority: "P2", channels: ["inApp", "email"] },
  /** Projeto premiado — sai na 1ª divulgação dos resultados (evento) ou da premiação (apresentação). */
  award_received: { category: "results", priority: "P1", channels: IN_APP_PUSH },

  // ── Tarefas ──────────────────────────────────────────────────────────────
  task_assigned: { category: "task", priority: "P1", channels: IN_APP_PUSH },
  task_due_soon: { category: "task", priority: "P1", channels: IN_APP_PUSH, pushTtlSeconds: 6 * 3600 },
  task_overdue: { category: "task", priority: "P1", channels: IN_APP_PUSH, pushTtlSeconds: 12 * 3600 },

  // ── Conta e solicitações administrativas ─────────────────────────────────
  account_created: { category: "account", priority: "P0", channels: ["inApp", "email"], inAppRequired: true },
  account_deactivated: { category: "account", priority: "P0", channels: IN_APP_PUSH_EMAIL, inAppRequired: true },
  account_role_changed: { category: "account", priority: "P0", channels: IN_APP_PUSH_EMAIL, inAppRequired: true },
  account_status_changed: { category: "account", priority: "P1", channels: IN_APP_PUSH, inAppRequired: true },
  admin_request_resolved: { category: "account", priority: "P1", channels: IN_APP_PUSH_EMAIL },

  /** Fallback para tipos sem produtor ainda (`form`, `update`). */
  general: { category: "account", priority: "P2", channels: IN_APP },
} as const satisfies Record<string, TriggerPolicy>;

export type NotificationTrigger = keyof typeof NOTIFICATION_POLICY;

const REQUEST_TRIGGERS = new Set<NotificationTrigger>([
  "event_invitation_received",
  "event_entry_request_received",
  "event_invitation_resolved",
  "admin_request_resolved",
]);

/** Aba da lista: convites/pedidos e suas respostas → Solicitações; avaliações à parte; tarefas/conta → Outros. */
export const resolveNotificationGroup = (trigger: NotificationTrigger): NotificationGroup => {
  if (REQUEST_TRIGGERS.has(trigger)) return "requests";
  const { category } = NOTIFICATION_POLICY[trigger];
  if (category === "evaluation") return "evaluations";
  if (category === "event" || category === "results" || category === "invitation") return "events";
  return "others";
};

const ALL_TRIGGERS = Object.keys(NOTIFICATION_POLICY) as NotificationTrigger[];
const ALL_TYPES = Object.keys(NOTIFICATION_REQUIRES_ACTION) as NotificationType[];

/** Filtro de uma aba: pelo `trigger` salvo; as antigas (sem ele) caem pelo `type`. */
export const notificationGroupQuery = (group: NotificationGroup) => ({
  $or: [
    { trigger: { $in: ALL_TRIGGERS.filter((t) => resolveNotificationGroup(t) === group) } },
    {
      trigger: { $exists: false },
      type: { $in: ALL_TYPES.filter((t) => resolveNotificationGroup(resolveNotificationTrigger(t, {})) === group) },
    },
  ],
});

/** Preferências iniciais por categoria — o que o usuário recebe antes de mexer em qualquer coisa. */
export const DEFAULT_CATEGORY_PREFERENCES: CategoryPreferences = {
  event: { inApp: true, push: true, email: true },
  invitation: { inApp: true, push: true, email: true },
  evaluation: { inApp: true, push: true, email: false },
  results: { inApp: true, push: true, email: true },
  task: { inApp: true, push: true, email: false },
  account: { inApp: true, push: true, email: true },
};

/**
 * Deduz o gatilho a partir de `type` + `content` para os call sites existentes (não ambíguos),
 * sem exigir que cada um passe `trigger`. Notificações `event` NÃO são deduzíveis (o `content`
 * não distingue "saiu" de "adicionado" de "convite respondido") — cada call site passa o
 * `trigger` explícito; sem ele cai no fallback silencioso `event_activity`.
 */
export const resolveNotificationTrigger = (type: NotificationType, content: unknown): NotificationTrigger => {
  const data = (content ?? {}) as { kind?: string; action?: string };

  switch (type) {
    case "event_invitation":
      return "event_invitation_received";
    case "event_entry_request":
      return "event_entry_request_received";
    case "task":
      if (data.kind === "due_soon") return "task_due_soon";
      if (data.kind === "overdue") return "task_overdue";
      return "task_assigned";
    case "account":
      if (data.action === "account_deactivated") return "account_deactivated";
      if (data.action === "role_changed") return "account_role_changed";
      if (data.action === "status_changed") return "account_status_changed";
      return "account_created";
    case "solicitation":
      return "admin_request_resolved";
    case "event":
      return "event_activity";
    case "presentation":
      return "presentation_started";
    default:
      return "general";
  }
};
