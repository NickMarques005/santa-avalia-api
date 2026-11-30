import { NotFoundError } from "@utils/errors";
import * as eventLifecycleRepo from "../repositories/eventLifecycle.repository";
import { DEFAULT_EVENT_TIMEZONE } from "../helpers/effectiveEventDates.helper";
import { LifecycleActions, describeLifecycleActions, getScheduledEndAt, getScheduledStartAt, isJobStale, toDate } from "../helpers/eventLifecyclePlan.helper";
import { EventLifecycleNotifications, PendingEvaluationsSummary } from "./eventLifecycleNotifications.service";
import { isLive, loadMappedEvent } from "./eventTransition.shared";

// ─── Leitura ───────────────────────────────────────────────────────────────────────────────────────────

export interface EventLifecycleInfo {
  status: string | null;
  isPublished: boolean;
  isArchived: boolean;
  timezone: string;
  /** Início/fim que valem para agendar (fim já considera a prorrogação). */
  scheduledStartAt: string | null;
  scheduledEndAt: string | null;
  /** Fim do período (sem prorrogação). */
  originalEndAt: string | null;
  extendedEndAt: string | null;
  actualStartAt: string | null;
  actualEndAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  /** Resultados congelados no encerramento — pré-condição para publicar. */
  rankFrozenAt: string | null;
  /** Resultados liberados ao público/participantes; `null` = não publicados. */
  resultsPublishedAt: string | null;
  lastExtension: { previousEndAt: string; newEndAt: string; reason: string; at: string } | null;
  lastTransitionError: { kind: "start" | "complete"; message: string; at: string; attempts: number } | null;
  jobsSyncedAt: string | null;
  /** O que dá para fazer AGORA (só estado; a permissão é checada nas rotas). */
  actions: LifecycleActions;
  /** Avaliações ainda abertas — o que encerrar/cancelar agora anula. */
  pendingEvaluations: PendingEvaluationsSummary;
}

const iso = (value: unknown): string | null => toDate(value as Date | string | null | undefined)?.toISOString() ?? null;

/** `GET /events/:id/lifecycle` — estado operacional + ações possíveis. */
export const getEventLifecycleInfo = async (eventId: string): Promise<EventLifecycleInfo> => {
  const snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);
  if (!snapshot || snapshot.isDeleted) throw new NotFoundError("Evento não encontrado.");

  const lifecycle = snapshot.lifecycle;
  const extension = lifecycle?.lastExtension;
  const error = lifecycle?.lastTransitionError;

  return {
    status: snapshot.status ?? null,
    isPublished: snapshot.isPublished === true,
    isArchived: snapshot.isArchived === true,
    timezone: DEFAULT_EVENT_TIMEZONE,
    scheduledStartAt: iso(getScheduledStartAt(snapshot)),
    scheduledEndAt: iso(getScheduledEndAt(snapshot)),
    originalEndAt: iso(snapshot.effectiveEndAt),
    extendedEndAt: iso(snapshot.extendedEndAt),
    actualStartAt: iso(snapshot.actualStartAt),
    actualEndAt: iso(snapshot.actualEndAt),
    cancelledAt: iso(lifecycle?.cancelledAt),
    cancelReason: lifecycle?.cancelReason ?? null,
    rankFrozenAt: iso(lifecycle?.rankFrozenAt),
    resultsPublishedAt: iso(lifecycle?.resultsPublishedAt),
    lastExtension: extension
      ? {
          previousEndAt: iso(extension.previousEndAt)!,
          newEndAt: iso(extension.newEndAt)!,
          reason: extension.reason,
          at: iso(extension.at)!,
        }
      : null,
    lastTransitionError: error
      ? { kind: error.kind, message: error.message, at: iso(error.at)!, attempts: error.attempts ?? 1 }
      : null,
    jobsSyncedAt: iso(lifecycle?.jobsSyncedAt),
    actions: describeLifecycleActions(snapshot),
    pendingEvaluations: await EventLifecycleNotifications.summarizePendingEvaluations(eventId),
  };
};

// ─── Lembretes e aviso de "falta pouco" (jobs de notificação, sem mudar o status) ───────────────────────────

/** Lembrete 24h (#7) / 1h (#8). No-op se o evento já não está `upcoming` ou o início mudou desde o agendamento. */
export const sendEventReminder = async (
  eventId: string,
  kind: "24h" | "1h",
  scheduledFor?: string | null,
): Promise<boolean> => {
  const snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);
  if (!snapshot || !isLive(snapshot) || snapshot.status !== "upcoming") return false;
  if (isJobStale(kind === "24h" ? "event-reminder-24h" : "event-reminder-1h", scheduledFor, snapshot)) return false;

  const event = await loadMappedEvent(eventId);
  if (!event) return false;
  await EventLifecycleNotifications.notifyEventReminder(event, kind);
  return true;
};

/** "Falta pouco para acabar" (#10). No-op se o evento não está `in_progress` ou o fim foi prorrogado desde o agendamento. */
export const sendEndingSoonAlert = async (eventId: string, scheduledFor?: string | null): Promise<boolean> => {
  const snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);
  if (!snapshot || !isLive(snapshot) || snapshot.status !== "in_progress") return false;
  if (isJobStale("event-ending-soon", scheduledFor, snapshot)) return false;

  const event = await loadMappedEvent(eventId);
  if (!event) return false;
  await EventLifecycleNotifications.notifyEventEndingSoon(event);
  return true;
};
