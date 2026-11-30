import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { findLatestEventActivityOfKinds } from "@domains/activities/repositories/eventActivity.repository";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { notifyLiveEvent } from "@domains/events/services/eventLiveNotifications.service";
import { loadLiveDashboard } from "@domains/events/services/eventLiveDashboard.service";
import { isAllEvaluationWorkDone } from "@domains/events/helpers/eventLive.helper";
import type { EventActivityKind } from "@app-types/features/activity/activity.types";
import { findEventForRecordAllEvaluationsCompletedIfDone } from "../repositories/evaluationLiveActivity.repository";

/** Fatos que voltam a criar trabalho pendente: depois deles, "todas concluídas" pode valer de novo. */
const REOPENING_KINDS: EventActivityKind[] = ["evaluation-reopened", "evaluation-claimed", "open-assignment-reopened"];

/**
 * "Todas as avaliações do evento foram concluídas": chamada após um envio, um "não compareceu" ou o encerramento de
 * vagas abertas. Só registra com o evento em andamento e a regra do painel do live (`isAllEvaluationWorkDone`) — que
 * conta também os vínculos abertos sem avaliador e os que ainda aceitam gente nova — e uma única vez, até que algo
 * reabra trabalho (reabertura, vínculo aberto reivindicado, vagas reabertas). Best-effort: quem chama engole a falha.
 */
export const recordAllEvaluationsCompletedIfDone = async (eventId: string): Promise<boolean> => {
  const event = await findEventForRecordAllEvaluationsCompletedIfDone(eventId);
  if (!event || event.status !== "in_progress") return false;

  if (!isAllEvaluationWorkDone(await loadLiveDashboard(eventId))) return false;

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
    message: `Todas as avaliações do evento ${bold(event.name)} foram concluídas.`,
  });
  return true;
};
