import { EvaluationsRepository } from "../repositories/evaluations.repository";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { findLatestEventActivityOfKinds } from "@domains/activities/repositories/eventActivity.repository";
import { bold } from "@domains/activities/helpers/activityMarkup.helper";
import { notifyLiveEvent } from "@domains/events/services/eventLiveNotifications.service";
import { EVALUATION_PENDING_STATUSES } from "@app-types/models/evaluation.model.types";
import type { EventActivityKind } from "@app-types/features/activity/activity.types";

const OPEN_STATUSES = [...EVALUATION_PENDING_STATUSES, "in_progress" as const];
/** Fatos que voltam a criar trabalho pendente: depois deles, "todas concluídas" pode valer de novo. */
const REOPENING_KINDS: EventActivityKind[] = ["evaluation-reopened", "evaluation-round-opened", "evaluation-claimed"];

/**
 * "Todas as avaliações do evento foram concluídas": chamada após um envio ou um "não compareceu". Só registra com o
 * evento em andamento, sem nenhuma avaliação aberta e ao menos uma enviada — e uma única vez, até que algo reabra
 * trabalho (reabertura, nova rodada, vínculo aberto reivindicado). Best-effort: quem chama já engole a falha.
 */
export const recordAllEvaluationsCompletedIfDone = async (eventId: string): Promise<boolean> => {
  const event = await AcademicEventModel.findById(eventId).select("name status").lean().exec();
  if (!event || event.status !== "in_progress") return false;

  const [open, completed] = await Promise.all([
    EvaluationsRepository.countByEventAndStatuses(eventId, OPEN_STATUSES),
    EvaluationsRepository.countByEventAndStatuses(eventId, ["completed"]),
  ]);
  if (open > 0 || completed === 0) return false;

  const [lastDone, lastReopened] = await Promise.all([
    findLatestEventActivityOfKinds(eventId, ["event-all-evaluations-completed"]),
    findLatestEventActivityOfKinds(eventId, REOPENING_KINDS),
  ]);
  if (lastDone && (!lastReopened || (lastDone.createdAt as Date) > (lastReopened.createdAt as Date))) return false;

  await recordEventActivity({
    eventId,
    kind: "event-all-evaluations-completed",
    scope: "evaluation",
    message: `Todas as avaliações do evento ${bold(event.name)} foram concluídas.`,
    entity: { type: "evaluation", label: event.name },
  });
  await notifyLiveEvent(eventId, {
    subType: "all_evaluations_completed",
    title: "Todas as avaliações concluídas",
    message: `Todas as avaliações do evento "${event.name}" foram concluídas.`,
  });
  return true;
};
