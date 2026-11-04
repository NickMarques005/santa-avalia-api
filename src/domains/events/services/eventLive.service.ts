import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { EventSession } from "@app-types/features/eventSession/eventSession.types";
import { eventPresence } from "@resources/socket/presence/eventPresence";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { EventSessionRepository } from "@domains/eventSessions/repositories/eventSession.repository";
import { EventLiveMember, EventLiveResponse } from "../dtos/eventLive.dto";
import { toDate } from "../helpers/eventLifecyclePlan.helper";
import {
  buildLivePermissions,
  computeLiveUserStats,
  pickLiveSettings,
  previewLiveMembers,
  toLiveOccurrences,
} from "../helpers/eventLive.helper";
import { buildDisciplinesBucket, buildProjectsBucket } from "../helpers/eventViewResources.helper";
import { loadLiveDashboard } from "./eventLiveDashboard.service";
import { getEventLifecycleInfo } from "./eventTransition.service";

/** Projetos do slider da aba Geral. */
const LIVE_PROJECTS_PREVIEW_LIMIT = 6;
/** Disciplinas da aba Geral (pills + popover do "+X"); o total real vem em `total`. */
const LIVE_DISCIPLINES_PREVIEW_LIMIT = 30;

const iso = (value: unknown): string | null => toDate(value as Date | string | null | undefined)?.toISOString() ?? null;

/** A presença vive no Redis: se ele falhar o live abre sem "online agora" em vez de falhar inteiro. */
const loadPresence = async (eventId: string): Promise<{ onlineCount: number; onlineMembers: EventLiveMember[] }> => {
  try {
    return await eventPresence.getPresenceSnapshot(eventId);
  } catch (err) {
    console.error("(eventLive) Falha ao ler a presença do evento:", err);
    return { onlineCount: 0, onlineMembers: [] };
  }
};

/**
 * `GET /events/:id/live` — tudo que a casca do evento em andamento (header + abas) precisa num fetch só.
 * `event` já vem de `loadEvent` (com membros). O bloco `lifecycle` (pendências por avaliador, erro de transição)
 * só vai para quem pode gerenciar o ciclo de vida.
 */
export const getEventLive = async (event: AcademicEvent, uid: string): Promise<EventLiveResponse> => {
  const eventId = event.id;
  const permissions = buildLivePermissions(event, uid);
  const me = (event.members ?? []).find((member) => member.uid === uid);

  const [dashboard, completedByUser, sessionDocs, presence, lifecycle, projects, disciplines] = await Promise.all([
    loadLiveDashboard(eventId),
    me ? EvaluationsRepository.aggregateCompletedByProjectForEvaluator(eventId, me.id) : Promise.resolve([]),
    EventSessionRepository.findAllByEventId(eventId),
    loadPresence(eventId),
    permissions.canManageLifecycle ? getEventLifecycleInfo(eventId) : Promise.resolve(null),
    buildProjectsBucket(eventId, LIVE_PROJECTS_PREVIEW_LIMIT),
    buildDisciplinesBucket(eventId, { limit: LIVE_DISCIPLINES_PREVIEW_LIMIT }),
  ]);

  const sessions = sessionDocs.map(
    (doc) => formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as unknown as EventSession,
  );

  return {
    id: eventId,
    name: event.name,
    slug: event.slug ?? "",
    shortDescription: event.shortDescription ?? null,
    description: event.description ?? null,
    status: event.status,
    imageUrl: event.image?.url ?? null,
    period: event.period ?? null,
    location: event.location ?? null,
    effectiveStartAt: iso(event.effectiveStartAt),
    effectiveEndAt: iso(event.effectiveEndAt),
    extendedEndAt: iso(event.extendedEndAt),

    memberCount: (event.memberIds ?? []).length,
    projectCount: projects.total,
    members: previewLiveMembers(event.members),
    activeNowCount: presence.onlineCount,
    onlineMembers: presence.onlineMembers,

    occurrences: toLiveOccurrences(sessions, event.period),

    resources: { projects, disciplines },

    settings: pickLiveSettings(event.settings),
    permissions,
    dashboard,
    userStats: computeLiveUserStats(completedByUser),

    publishedAt: iso(event.publishedAt),
    startedAt: iso(event.actualStartAt),
    completedAt: iso(event.actualEndAt),
    resultsPublishedAt: iso(event.lifecycle?.resultsPublishedAt),

    lifecycle,

    createdAt: iso((event as { createdAt?: unknown }).createdAt) ?? "",
    updatedAt: iso((event as { updatedAt?: unknown }).updatedAt) ?? "",
  };
};
