import { Types } from "mongoose";
import { toIsoString } from "@domains/public/helpers/publicEventMapper.helper";
import {
  aggregateProfileEvaluationsByEvent,
  filterVisibleEventIds,
  findEvaluationEventIds,
} from "../repositories/profileActivity.repository";
import {
  findMilestoneEvents,
  findRecentMemberships,
  findResponsibleDisciplines,
} from "../repositories/profileHighlights.repository";
import { ProfileDisciplineItem, ProfileMilestoneItem } from "../dtos/response/profileHighlights.dto";
import { loadProfileTarget } from "./profileActivity.service";

const MAX_DISCIPLINES = 24;
const MAX_MILESTONES = 10;
const MEMBERSHIP_SCAN = 40;

const unique = (ids: Types.ObjectId[]): Types.ObjectId[] => [...new Map(ids.map((id) => [String(id), id])).values()];

/**
 * Disciplinas em que a pessoa é responsável acadêmica, agrupadas por nome (mais eventos primeiro).
 * Mesma visibilidade dos eventos; para quem não é o dono, some o que o evento esconde (`showDisciplines = false`).
 */
export const listProfileDisciplinesService = async (
  username: string,
  viewerUid: string | undefined,
): Promise<ProfileDisciplineItem[]> => {
  const { userId, isOwner, filter } = await loadProfileTarget(username, viewerUid);
  const disciplines = await findResponsibleDisciplines(userId);
  if (disciplines.length === 0) return [];

  const visibleFilter = isOwner ? filter : { ...filter, "settings.display.showDisciplines": { $ne: false } };
  const visibleEventIds = new Set(
    (
      await filterVisibleEventIds(
        unique(disciplines.map((discipline) => new Types.ObjectId(discipline.eventId))),
        visibleFilter,
      )
    ).map(String),
  );

  const eventsByName = new Map<string, { name: string; events: Set<string> }>();
  for (const discipline of disciplines) {
    if (!visibleEventIds.has(discipline.eventId)) continue;
    const key = discipline.name.trim().toLocaleLowerCase("pt-BR");
    const entry = eventsByName.get(key) ?? { name: discipline.name.trim(), events: new Set<string>() };
    entry.events.add(discipline.eventId);
    eventsByName.set(key, entry);
  }

  return [...eventsByName.values()]
    .map(({ name, events }) => ({ name, eventCount: events.size }))
    .sort((a, b) => b.eventCount - a.eventCount || a.name.localeCompare(b.name, "pt-BR"))
    .slice(0, MAX_DISCIPLINES);
};

/**
 * Marcos recentes da participação (entrou em evento / concluiu avaliações), do mais novo ao mais antigo.
 * Só eventos visíveis ao visitante e nunca cancelados; sem nome de projeto, sem nota, sem ações de gestão.
 */
export const listProfileMilestonesService = async (
  username: string,
  viewerUid: string | undefined,
): Promise<ProfileMilestoneItem[]> => {
  const { userId, filter } = await loadProfileTarget(username, viewerUid);

  const [memberships, evaluationEventIds] = await Promise.all([
    findRecentMemberships(userId, MEMBERSHIP_SCAN),
    findEvaluationEventIds(userId),
  ]);

  const candidateIds = unique([...memberships.map((m) => m.eventId), ...evaluationEventIds]);
  if (candidateIds.length === 0) return [];

  const visibleIds = await filterVisibleEventIds(candidateIds, { $and: [filter, { status: { $ne: "cancelled" } }] });
  if (visibleIds.length === 0) return [];

  const [events, evaluations] = await Promise.all([
    findMilestoneEvents(userId, visibleIds),
    aggregateProfileEvaluationsByEvent(userId, visibleIds),
  ]);
  const eventById = new Map(events.map((event) => [String(event._id), event]));
  const toEvent = (id: string) => {
    const event = eventById.get(id);
    return event ? { id, slug: event.slug, name: event.name } : null;
  };

  const milestones: ProfileMilestoneItem[] = [];

  for (const membership of memberships) {
    const id = String(membership.eventId);
    const event = eventById.get(id);
    const at = toIsoString(membership.joinedAt);
    if (!event || !at || !(event.isMember || event.isOrganizer)) continue;
    milestones.push({
      id: `joined:${id}`,
      type: "joined",
      at,
      event: { id, slug: event.slug, name: event.name },
      role: event.isOrganizer ? "organizer" : "member",
    });
  }

  for (const [id, evaluation] of evaluations) {
    const event = toEvent(id);
    const at = toIsoString(evaluation.lastCompletedAt);
    if (!event || !at || evaluation.completed === 0) continue;
    milestones.push({ id: `evaluated:${id}`, type: "evaluated", at, event, count: evaluation.completed });
  }

  return milestones.sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX_MILESTONES);
};
