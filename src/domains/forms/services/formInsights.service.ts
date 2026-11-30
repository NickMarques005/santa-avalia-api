import { FormRepository } from "../repositories/form.repository";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { findEventIdsForMember } from "@domains/events/repositories/eventMembers.repository";
import { FormTemplateRepository } from "@domains/templates/form/repositories/formTemplate.repository";
import * as formBuilderPresenceStore from "@resources/socket/presence/formBuilderPresence.store";
import type { FormEditingNowItem } from "@app-types/features/formBuilder/formBuilderPresence.types";
import { DAY_MS, OVERVIEW_STALE_DRAFT_DAYS, OVERVIEW_TIMEZONE, OVERVIEW_WINDOW_DAYS, countDraftForms, isEventFormOfMember, isFormRelatedToUser, loadPresenceAccess, toDayKey, toPercent } from "./form.shared";

/** Ids (dentre `formIds`) cuja presença o usuário pode ver. Usado pelo REST e pela assinatura via socket. */
export const filterPresenceVisibleFormIds = async (uid: string, formIds: string[]): Promise<string[]> => {
  const { userId, forms, memberEvents } = await loadPresenceAccess(uid, formIds);
  if (!userId) return [];
  return forms
    .filter((form) =>
      form.type === "event" ? isEventFormOfMember(form, memberEvents) : isFormRelatedToUser(form, userId),
    )
    .map((form) => String(form._id));
};

/** GET /forms/presence — `{ [formId]: actors[] }` só dos forms visíveis ao usuário. */
export const getFormsPresenceService = async (uid: string, formIds: string[]) => {
  const visible = await filterPresenceVisibleFormIds(uid, formIds);
  return Object.fromEntries(visible.map((id) => [id, formBuilderPresenceStore.getActors(id)]));
};

/** GET /forms/presence/editing-now — forms que o usuário editou e que têm OUTRAS pessoas editando agora. */
export const getFormsEditingNowService = async (uid: string): Promise<FormEditingNowItem[]> => {
  const activeIds = formBuilderPresenceStore.getActiveFormIds();
  if (activeIds.length === 0) return [];
  const { userId, forms, memberEvents } = await loadPresenceAccess(uid, activeIds);
  if (!userId) return [];
  return forms
    .filter(
      (form) =>
        isFormRelatedToUser(form, userId) && (form.type !== "event" || isEventFormOfMember(form, memberEvents)),
    )
    .map((form) => ({
      formId: String(form._id),
      title: form.title,
      type: form.type,
      eventId: form.eventId ? String(form.eventId) : null,
      actors: formBuilderPresenceStore.getActors(String(form._id)).filter((actor) => actor.id !== userId),
    }))
    .filter((item) => item.actors.length > 0);
};

export const getFormBuilderStatsService = async (_uid: string) => {
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [openDraftsCount, popularTemplatesThisWeekCount] = await Promise.all([
    countDraftForms(),
    FormTemplateRepository.countRecentlyUsed(sevenDaysAgo),
  ]);

  return {
    buildingNowCount: formBuilderPresenceStore.getActiveFormsCount(),
    openDraftsCount,
    popularTemplatesThisWeekCount,
  };
};

/**
 * Painel da FormsOverviewPage ("Meus Formulários") — escopado ao usuário autenticado, cobrindo os dois
 * tipos de form que ele "possui": `single` (`ownerId` = ele) e `event` (dos eventos em que é membro —
 * mesmo critério de `listMyFormsService`/`counts.project`).
 *
 * "Respostas" = avaliações concluídas dos forms `event` (forms `single` não têm avaliações).
 * Taxa de resposta = concluídas / elegíveis (tudo que já abriu: exclui agendadas); `deltaPoints` compara
 * a atividade dos últimos 14 dias com os 14 anteriores (`null` se alguma janela não teve avaliações).
 * "Precisam de atenção" = forms `event` publicados sem nenhuma resposta + rascunhos parados há 14+ dias.
 */
export const getFormsOverviewService = async (uid: string) => {
  const requesterOid = await resolveUserObjectId(uid);
  const eventIds = requesterOid ? await findEventIdsForMember(requesterOid) : [];
  const now = Date.now();
  const currentStart = new Date(now - OVERVIEW_WINDOW_DAYS * DAY_MS);
  const previousStart = new Date(now - 2 * OVERVIEW_WINDOW_DAYS * DAY_MS);

  const counts = await FormRepository.aggregateOverview(
    requesterOid,
    eventIds,
    new Date(now - 7 * DAY_MS),
    new Date(now - OVERVIEW_STALE_DRAFT_DAYS * DAY_MS),
  );
  const responses = await EvaluationsRepository.aggregateResponsesSummaryByForms(
    counts.eventFormIds,
    currentStart,
    previousStart,
    OVERVIEW_TIMEZONE,
  );

  const answered = new Set(responses.completedFormIds);
  const withoutResponses = counts.publishedEventFormIds.filter((id) => !answered.has(id)).length;
  const countByDay = new Map(responses.daily.map((d) => [d.day, d.count]));
  const daily = Array.from({ length: OVERVIEW_WINDOW_DAYS }, (_, i) =>
    countByDay.get(toDayKey(new Date(now - (OVERVIEW_WINDOW_DAYS - 1 - i) * DAY_MS))) ?? 0,
  );
  const rate = toPercent(responses.totals);
  const currentRate = toPercent(responses.current);
  const previousRate = toPercent(responses.previous);

  return {
    forms: {
      published: counts.published,
      drafts: counts.drafts,
      archived: counts.archived,
      closed: counts.closed,
      total: counts.published + counts.drafts + counts.archived + counts.closed,
      publishedThisWeek: counts.publishedSinceWeekAgo,
    },
    responses: {
      total: responses.totals.completed,
      periodDays: OVERVIEW_WINDOW_DAYS,
      currentPeriod: responses.current.completed,
      previousPeriod: responses.previous.completed,
      daily,
    },
    responseRate: {
      percent: rate,
      deltaPoints: currentRate !== null && previousRate !== null ? currentRate - previousRate : null,
    },
    attention: {
      total: withoutResponses + counts.staleDrafts,
      withoutResponses,
      staleDrafts: counts.staleDrafts,
      staleDraftDays: OVERVIEW_STALE_DRAFT_DAYS,
    },
  };
};
