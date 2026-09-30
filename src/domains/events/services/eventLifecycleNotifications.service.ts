import { NotificationService } from "@domains/notifications/services/notification.service";
import type { NotificationTrigger } from "@domains/notifications/policy/notificationPolicy";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { EVALUATION_PENDING_STATUSES } from "@app-types/models/evaluation.model.types";
import type { AcademicEvent } from "@app-types/features/event/event.types";
import { formatEventDateTime } from "../helpers/eventDateFormat.helper";
import { ENDING_SOON_LEAD_MS, toDate } from "../helpers/eventLifecyclePlan.helper";

/**
 * Notificações do ciclo de vida agendado (matriz D3: #7 a #13). Só decide QUEM recebe e COM QUE gatilho; os
 * canais reais (in-app/push/e-mail) saem da política + preferências de cada destinatário no processador.
 * Todas são best-effort: a transição já foi persistida, então falha de aviso nunca falha (nem repete) a transição.
 */

export interface LifecycleActor {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

const unique = (ids: string[]) => Array.from(new Set(ids.filter(Boolean)));

interface Audience {
  organizers: string[];
  evaluators: string[];
  /** Organizadores ∪ membros ∪ avaliadores. */
  everyone: string[];
}

const resolveAudience = async (event: AcademicEvent): Promise<Audience> => {
  const organizers = unique((event.organizerIds ?? []).map(String));
  const evaluators = unique(await EvaluationsRepository.findEvaluatorIdsByEvent(event.id));
  const everyone = unique([...(event.memberIds ?? []).map(String), ...organizers, ...evaluators]);
  return { organizers, evaluators, everyone };
};

interface NotificationDraft {
  trigger: NotificationTrigger;
  subType: string;
  title: string;
  message: string;
  dedupeKey: string;
}

const send = async (
  event: AcademicEvent,
  userIds: string[],
  draft: NotificationDraft,
  opts: { actor?: LifecycleActor; excludeUserId?: string | null } = {},
) => {
  const recipients = unique(userIds).filter((userId) => userId !== (opts.excludeUserId ?? ""));
  if (recipients.length === 0) return;

  const results = await Promise.allSettled(
    recipients.map((userId) =>
      NotificationService.dispatchNotification({
        userId,
        type: "event",
        trigger: draft.trigger,
        subType: draft.subType,
        title: draft.title,
        message: draft.message,
        dedupeKey: draft.dedupeKey,
        content: {
          eventId: event.id,
          eventName: event.name,
          eventDate: event.effectiveStartAt ?? undefined,
          actor: opts.actor
            ? { id: opts.actor.id, name: opts.actor.name, avatarUrl: opts.actor.avatarUrl ?? undefined }
            : undefined,
        },
      }),
    ),
  );
  const failed = results.filter((r) => r.status === "rejected").length;
  if (failed > 0) {
    console.error(`(eventLifecycleNotifications) ${failed}/${recipients.length} notificações "${draft.trigger}" não foram enfileiradas.`);
  }
};

const ms = (value: Date | string | null | undefined) => toDate(value)?.getTime() ?? 0;

/** #9 — o evento começou. Organizadores e avaliadores (push); demais membros só in-app. */
export const notifyEventStarted = async (
  event: AcademicEvent,
  opts: { manual: boolean; actor?: LifecycleActor; excludeUserId?: string | null },
) => {
  const audience = await resolveAudience(event);
  const dedupeKey = `event-started:${event.id}:${ms(event.actualStartAt)}`;
  const message = opts.manual
    ? `O evento "${event.name}" foi iniciado antes do horário previsto.`
    : `O evento "${event.name}" começou.`;
  const subType = "started";

  const priority = unique([...audience.organizers, ...audience.evaluators]);
  const others = audience.everyone.filter((userId) => !priority.includes(userId));

  await send(event, priority, { trigger: "event_started", subType, title: "Evento em andamento", message, dedupeKey }, opts);
  await send(event, others, { trigger: "event_started_info", subType, title: "Evento em andamento", message, dedupeKey }, opts);
};

/** #7 (24h, todos os envolvidos — in-app) e #8 (1h, organizadores e avaliadores — push). */
export const notifyEventReminder = async (event: AcademicEvent, kind: "24h" | "1h") => {
  const audience = await resolveAudience(event);
  const start = toDate(event.effectiveStartAt);
  if (!start) return;
  const when = formatEventDateTime(start);

  if (kind === "24h") {
    await send(event, audience.everyone, {
      trigger: "event_reminder_24h",
      subType: "reminder_24h",
      title: "O evento é amanhã",
      message: `O evento "${event.name}" começa em ${when}.`,
      dedupeKey: `event-reminder-24h:${event.id}:${start.getTime()}`,
    });
    return;
  }

  await send(event, unique([...audience.organizers, ...audience.evaluators]), {
    trigger: "event_reminder_1h",
    subType: "reminder_1h",
    title: "O evento começa em 1 hora",
    message: `O evento "${event.name}" começa em ${when}.`,
    dedupeKey: `event-reminder-1h:${event.id}:${start.getTime()}`,
  });
};

export interface PendingEvaluationsSummary {
  total: number;
  byStatus: Record<"scheduled" | "available" | "in_progress" | "paused", number>;
  /** Quantos avaliadores distintos ainda têm algo pendente. */
  evaluators: number;
  perEvaluator: { evaluatorId: string; pending: number }[];
}

const OPEN_STATUSES = [...EVALUATION_PENDING_STATUSES, "in_progress", "paused"] as const;

/** Avaliações ainda abertas do evento (sem nota enviada) — base do "falta pouco" e do aviso de encerrar/cancelar. */
export const summarizePendingEvaluations = async (eventId: string): Promise<PendingEvaluationsSummary> => {
  const rows = await EvaluationsRepository.countByEvaluatorAndStatusForEvent(eventId, [...OPEN_STATUSES]);
  const byStatus = { scheduled: 0, available: 0, in_progress: 0, paused: 0 };
  const perEvaluator = new Map<string, number>();
  for (const row of rows) {
    if (row.status in byStatus) byStatus[row.status as keyof typeof byStatus] += row.count;
    perEvaluator.set(row.evaluatorId, (perEvaluator.get(row.evaluatorId) ?? 0) + row.count);
  }
  const total = Object.values(byStatus).reduce((acc, n) => acc + n, 0);
  return {
    total,
    byStatus,
    evaluators: perEvaluator.size,
    perEvaluator: Array.from(perEvaluator, ([evaluatorId, pending]) => ({ evaluatorId, pending })),
  };
};

/**
 * #10 — falta pouco para acabar. Só quem tem avaliação pendente é avisado (cada um com a sua contagem);
 * o organizador recebe o resumo. Sem nenhuma pendência não há o que avisar.
 */
export const notifyEventEndingSoon = async (event: AcademicEvent) => {
  const end = toDate(event.extendedEndAt) ?? toDate(event.effectiveEndAt);
  const summary = await summarizePendingEvaluations(event.id);
  if (!end || summary.total === 0) return;

  const minutes = Math.round(ENDING_SOON_LEAD_MS / 60_000);
  const dedupeKey = `event-ending-soon:${event.id}:${end.getTime()}`;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  await Promise.allSettled(
    summary.perEvaluator.map(({ evaluatorId, pending }) =>
      send(event, [evaluatorId], {
        trigger: "event_ending_soon",
        subType: "ending_soon",
        title: "O evento está acabando",
        message: `Faltam cerca de ${minutes} minutos para o fim de "${event.name}". Você ainda tem ${plural(pending, "avaliação pendente", "avaliações pendentes")}.`,
        dedupeKey,
      }),
    ),
  );

  const organizers = unique((event.organizerIds ?? []).map(String));
  await send(event, organizers, {
    trigger: "event_ending_soon",
    subType: "ending_soon",
    title: "O evento está acabando",
    message: `Faltam cerca de ${minutes} minutos para o fim de "${event.name}": ${plural(summary.total, "avaliação pendente", "avaliações pendentes")} com ${plural(summary.evaluators, "avaliador", "avaliadores")}.`,
    dedupeKey: `${dedupeKey}:summary`,
  });
};

/**
 * #11 (encerrou no horário: organizadores e avaliadores, in-app + push) e #12 (encerrado antes do previsto
 * por um organizador: TODOS, P0) — um único aviso por pessoa, nunca os dois.
 */
export const notifyEventCompleted = async (
  event: AcademicEvent,
  opts: { manual: boolean; actor?: LifecycleActor; excludeUserId?: string | null },
) => {
  const audience = await resolveAudience(event);
  const dedupeKey = `event-completed:${event.id}:${ms(event.actualEndAt)}`;

  if (opts.manual) {
    await send(
      event,
      audience.everyone,
      {
        trigger: "event_schedule_changed",
        subType: "completed",
        title: "Evento encerrado antes do previsto",
        message: `O evento "${event.name}" foi encerrado antes do horário previsto.`,
        dedupeKey,
      },
      opts,
    );
    return;
  }

  await send(
    event,
    unique([...audience.organizers, ...audience.evaluators]),
    {
      trigger: "event_completed",
      subType: "completed",
      title: "Evento encerrado",
      message: `O evento "${event.name}" foi encerrado.`,
      dedupeKey,
    },
    opts,
  );
};

/** #12 — prazo estendido (todos). */
export const notifyEventExtended = async (
  event: AcademicEvent,
  opts: { newEndAt: Date; reason: string; actor?: LifecycleActor; excludeUserId?: string | null },
) => {
  const audience = await resolveAudience(event);
  await send(
    event,
    audience.everyone,
    {
      trigger: "event_schedule_changed",
      subType: "extended",
      title: "Prazo do evento estendido",
      message: `O evento "${event.name}" foi estendido e agora termina em ${formatEventDateTime(opts.newEndAt)}. Motivo: ${opts.reason}`,
      dedupeKey: `event-extended:${event.id}:${opts.newEndAt.getTime()}`,
    },
    opts,
  );
};

/** #12 — evento cancelado (todos). */
export const notifyEventCancelled = async (
  event: AcademicEvent,
  opts: { reason: string; actor?: LifecycleActor; excludeUserId?: string | null },
) => {
  const audience = await resolveAudience(event);
  await send(
    event,
    audience.everyone,
    {
      trigger: "event_schedule_changed",
      subType: "cancelled",
      title: "Evento cancelado",
      message: `O evento "${event.name}" foi cancelado. Motivo: ${opts.reason}`,
      dedupeKey: `event-cancelled:${event.id}:${ms(event.lifecycle?.cancelledAt)}`,
    },
    opts,
  );
};

/** #13 — a transição automática falhou depois de esgotar as tentativas: avisa os organizadores (in-app). */
export const notifyLifecycleFailure = async (
  event: AcademicEvent,
  opts: { kind: "start" | "complete"; message: string },
) => {
  const organizers = unique((event.organizerIds ?? []).map(String));
  const action = opts.kind === "start" ? "iniciar" : "encerrar";
  await send(event, organizers, {
    trigger: "event_lifecycle_failed",
    subType: "transition_failed",
    title: "Falha ao atualizar o evento",
    message: `Não foi possível ${action} automaticamente o evento "${event.name}". Use o controle manual do evento (${opts.message}).`,
    dedupeKey: `event-lifecycle-failed:${event.id}:${opts.kind}`,
  });
};

export const EventLifecycleNotifications = {
  notifyEventStarted,
  notifyEventReminder,
  notifyEventEndingSoon,
  notifyEventCompleted,
  notifyEventExtended,
  notifyEventCancelled,
  notifyLifecycleFailure,
  summarizePendingEvaluations,
};

