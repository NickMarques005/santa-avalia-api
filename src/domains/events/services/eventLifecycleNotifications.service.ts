import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { NotificationService } from "@domains/notifications/services/notification.service";
import type { NotificationTrigger } from "@domains/notifications/policy/notificationPolicy";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { findUserIdsByRoles } from "@domains/users/repositories/user.repository";
import { EVALUATION_PENDING_STATUSES } from "@domains/evaluations/models/evaluation.model.types";
import { findProjectAuthorsByEvent } from "@domains/projects/services/projectAuthors.service";
import { resolveOwnerAwards } from "@domains/awards/services/award.service";
import type { AcademicEvent } from "@app-types/features/event/event.types";
import { formatEventDateTime } from "../helpers/eventDateFormat.helper";
import { ENDING_SOON_LEAD_MS, toDate } from "../helpers/eventLifecyclePlan.helper";
import { resolveEventSettings } from "../helpers/resolveEventSettings";
import { countEvaluationsForNotifyEventCompleted, countProjectsForNotifyEventCompleted } from "../repositories/eventLifecycleNotifications.repository";

/**
 * Notificações do ciclo de vida agendado. Só decide QUEM recebe e COM QUE gatilho; os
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

/** Organizadores + membros cujo cargo (da conta) está em `notifications.notifyRoles` — quem recebe os avisos de gestão. */
const resolveOrganizers = async (event: AcademicEvent): Promise<string[]> => {
  const { notifyRoles } = resolveEventSettings(event.settings).notifications;
  const byRole = await findUserIdsByRoles((event.memberIds ?? []).map(String), notifyRoles ?? []);
  return unique([...(event.organizerIds ?? []).map(String), ...byRole]);
};

const resolveAudience = async (event: AcademicEvent): Promise<Audience> => {
  const organizers = await resolveOrganizers(event);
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
  /** Contexto extra para o front rotear o clique (ex.: projeto do #21). */
  metadata?: Record<string, unknown>;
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
          ...(draft.metadata ? { metadata: draft.metadata } : {}),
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
    ? `O evento ${bold(event.name)} foi iniciado antes do horário previsto.`
    : `O evento ${bold(event.name)} começou.`;
  const subType = "started";

  const priority = unique([...audience.organizers, ...audience.evaluators]);
  const others = audience.everyone.filter((userId) => !priority.includes(userId));

  // `progressKey` coloca o aviso no mesmo fluxo de "visto" dos marcos do evento: o front mostra o popup "O evento
  // começou" (em vez de toast), uma vez, e marca como visto ao dispensar. Imagem/local alimentam o banner do popup.
  const metadata = {
    progressKey: "event-started",
    kind: "event_started",
    imageUrl: event.image?.url ?? null,
    locationName: event.location?.name ?? null,
  };

  await send(event, priority, { trigger: "event_started", subType, title: "Evento em andamento", message, dedupeKey, metadata }, opts);
  await send(event, others, { trigger: "event_started_info", subType, title: "Evento em andamento", message, dedupeKey, metadata }, opts);
};

/** #7 (24h, todos os envolvidos — in-app) e #8 (1h, organizadores e avaliadores — push). */
export const notifyEventReminder = async (event: AcademicEvent, kind: "24h" | "1h") => {
  if (!resolveEventSettings(event.settings).notifications.reminders.beforeStart) return;
  const audience = await resolveAudience(event);
  const start = toDate(event.effectiveStartAt);
  if (!start) return;
  const when = formatEventDateTime(start);

  if (kind === "24h") {
    await send(event, audience.everyone, {
      trigger: "event_reminder_24h",
      subType: "reminder_24h",
      title: "O evento é amanhã",
      message: `O evento ${bold(event.name)} começa em ${when}.`,
      dedupeKey: `event-reminder-24h:${event.id}:${start.getTime()}`,
    });
    return;
  }

  await send(event, unique([...audience.organizers, ...audience.evaluators]), {
    trigger: "event_reminder_1h",
    subType: "reminder_1h",
    title: "O evento começa em 1 hora",
    message: `O evento ${bold(event.name)} começa em ${when}.`,
    dedupeKey: `event-reminder-1h:${event.id}:${start.getTime()}`,
  });
};

export interface PendingEvaluationsSummary {
  total: number;
  byStatus: Record<"scheduled" | "available" | "in_progress", number>;
  /** Quantos avaliadores distintos ainda têm algo pendente. */
  evaluators: number;
  perEvaluator: { evaluatorId: string; pending: number }[];
}

const OPEN_STATUSES = [...EVALUATION_PENDING_STATUSES, "in_progress"] as const;

/** Avaliações ainda abertas do evento (sem nota enviada) — base do "falta pouco" e do aviso de encerrar/cancelar. */
export const summarizePendingEvaluations = async (eventId: string): Promise<PendingEvaluationsSummary> => {
  const rows = await EvaluationsRepository.countByEvaluatorAndStatusForEvent(eventId, [...OPEN_STATUSES]);
  const byStatus = { scheduled: 0, available: 0, in_progress: 0 };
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
  if (!resolveEventSettings(event.settings).notifications.reminders.endingSoon) return;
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
        message: `Faltam cerca de ${minutes} minutos para o fim de ${bold(event.name)}. Você ainda tem ${plural(pending, "avaliação pendente", "avaliações pendentes")}.`,
        dedupeKey,
      }),
    ),
  );

  const organizers = await resolveOrganizers(event);
  await send(event, organizers, {
    trigger: "event_ending_soon",
    subType: "ending_soon",
    title: "O evento está acabando",
    message: `Faltam cerca de ${minutes} minutos para o fim de ${bold(event.name)}: ${plural(summary.total, "avaliação pendente", "avaliações pendentes")} com ${plural(summary.evaluators, "avaliador", "avaliadores")}.`,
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
  const [audience, projectCount, evaluationCount] = await Promise.all([
    resolveAudience(event),
    countProjectsForNotifyEventCompleted(event.id),
    countEvaluationsForNotifyEventCompleted(event.id),
  ]);
  const dedupeKey = `event-completed:${event.id}:${ms(event.actualEndAt)}`;
  // `popup` marca os dois avisos de encerramento para o popup "Evento encerrado" do front (o manual sai como
  // event_schedule_changed, que também cobre prorrogação/cancelamento).
  const metadata = { popup: "event_closed", imageUrl: event.image?.url ?? null, projectCount, evaluationCount };

  if (opts.manual) {
    await send(
      event,
      audience.everyone,
      {
        trigger: "event_schedule_changed",
        subType: "completed",
        title: "Evento encerrado antes do previsto",
        message: `O evento ${bold(event.name)} foi encerrado antes do horário previsto.`,
        dedupeKey,
        metadata,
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
      message: `O evento ${bold(event.name)} foi encerrado.`,
      dedupeKey,
      metadata,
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
      message: `O evento ${bold(event.name)} foi estendido e agora termina em ${formatEventDateTime(opts.newEndAt)}. Motivo: ${opts.reason}`,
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
      message: `O evento ${bold(event.name)} foi cancelado. Motivo: ${opts.reason}`,
      dedupeKey: `event-cancelled:${event.id}:${ms(event.lifecycle?.cancelledAt)}`,
      // Popup "Evento cancelado" no front (motivo + imagem do evento).
      metadata: { popup: "event_cancelled", imageUrl: event.image?.url ?? null, reason: opts.reason },
    },
    opts,
  );
};

/**
 * #19 — resultados publicados (organizadores, membros, avaliadores e as contas AUTORAS dos projetos — o e-mail do
 * integrante é o da conta) e #21 — feedback disponível, só para as contas autoras de projetos com ao menos uma
 * avaliação válida com comentário. Um aviso de cada tipo por pessoa; a dedupeKey não inclui o horário da
 * publicação (e o chamador só notifica na 1ª publicação do evento).
 */
export const notifyResultsPublished = async (
  event: AcademicEvent,
  opts: { actor?: LifecycleActor; excludeUserId?: string | null },
) => {
  const [audience, authors, projectIdsWithFeedback, projectCount, evaluationCount, awards] = await Promise.all([
    resolveAudience(event),
    findProjectAuthorsByEvent(event.id),
    EvaluationsRepository.findProjectIdsWithFeedback(event.id),
    countProjectsForNotifyEventCompleted(event.id),
    countEvaluationsForNotifyEventCompleted(event.id),
    resolveOwnerAwards({ type: "event", id: event.id }, false),
  ]);

  await send(
    event,
    unique([...audience.everyone, ...authors.flatMap((author) => author.userIds)]),
    {
      trigger: "results_published",
      subType: "results_published",
      title: "Resultados publicados",
      message: `Os resultados do evento ${bold(event.name)} já estão disponíveis.`,
      dedupeKey: `results-published:${event.id}`,
      // Números do popup "Resultados publicados" no front.
      metadata: { projectCount, evaluationCount, evaluatorCount: audience.evaluators.length },
    },
    opts,
  );

  const withFeedback = new Set(projectIdsWithFeedback);
  await Promise.allSettled(
    authors
      .filter((author) => author.userIds.length > 0 && withFeedback.has(author.projectId))
      .map((author) =>
        send(
          event,
          author.userIds,
          {
            trigger: "feedback_available",
            subType: "feedback_available",
            title: "Você recebeu feedback",
            message: `Os avaliadores deixaram comentários sobre o projeto ${bold(author.name)} no evento ${bold(event.name)}.`,
            dedupeKey: `feedback-available:${event.id}:${author.projectId}`,
            metadata: { projectId: author.projectId, projectName: author.name, projectSlug: author.slug },
          },
          opts,
        ),
      ),
  );

  // Um aviso por prêmio × projeto premiado, só para autores com conta.
  const authorsByProject = new Map(authors.map((author) => [author.projectId, author]));
  await Promise.allSettled(
    awards.items.flatMap((award) =>
      award.winners.flatMap((winner) => {
        const author = authorsByProject.get(winner.projectId);
        if (!author || author.userIds.length === 0) return [];
        return [
          send(
            event,
            author.userIds,
            {
              trigger: "award_received",
              subType: "award_received",
              title: "Projeto premiado",
              message: `O projeto ${bold(author.name)} recebeu a premiação ${bold(award.name)} no evento ${bold(event.name)}.`,
              dedupeKey: `award-received:${award.id}:${winner.projectId}`,
              metadata: { projectId: author.projectId, projectName: author.name, projectSlug: author.slug, awardName: award.name },
            },
            opts,
          ),
        ];
      }),
    ),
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
    message: `Não foi possível ${action} automaticamente o evento ${bold(event.name)}. Use o controle manual do evento (${opts.message}).`,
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
  notifyResultsPublished,
  notifyLifecycleFailure,
  summarizePendingEvaluations,
};

