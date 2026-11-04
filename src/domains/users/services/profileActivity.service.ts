import { Types } from "mongoose";
import { ForbiddenError, NotFoundError } from "@utils/errors";
import { EVENT_FINISHED_STATUSES, EventStatus } from "@app-types/features/event/event.structure.types";
import { findUserByUsernameLean } from "@domains/users/repositories/user.repository";
import { buildPublicEventFilter, toPublicEventStatus } from "@domains/public/helpers/publicVisibility.helper";
import { resolvePublicEndDate, toIsoString } from "@domains/public/helpers/publicEventMapper.helper";
import { buildPublicPage, PublicPage } from "@domains/public/dtos/publicShared.dto";
import { countPublicProjectsByEventIds } from "@domains/public/repositories/publicProject.repository";
import { resolveProfileAccess } from "../helpers/profileAccess.helper";
import {
  aggregateProfileEvaluationsByEvent,
  aggregateProfileEvaluationStats,
  aggregateProfileEventCounts,
  countPersistedReportsByUser,
  countProfileEvents,
  filterVisibleEventIds,
  findEvaluationEventIds,
  findJoinedAtByEvent,
  findProfileEventsPage,
} from "../repositories/profileActivity.repository";
import { ListProfileEventsQuery } from "../dtos/request/profileActivity.dto";
import { ProfileEventItem, ResponseProfileStatsDto } from "../dtos/response/profileActivity.dto";

const ONGOING_STATUSES: EventStatus[] = ["in_progress"];
/** Rascunho nunca entra; cancelado só para o dono (o filtro público já o exclui para os demais). */
const OWNER_EVENT_STATUSES: EventStatus[] = ["upcoming", ...ONGOING_STATUSES, ...EVENT_FINISHED_STATUSES, "cancelled"];

/**
 * Quais eventos entram no perfil (e nos números).
 * - Dono: tudo que é dele (publicado, não apagado, não arquivado), inclusive eventos privados/internos e cancelados.
 * - Demais: só o que já poderiam ver na área pública — MESMA regra (`buildPublicEventFilter`) — e sem
 *   os eventos que escondem a lista de membros (`display.showMembers = false`): listá-los revelaria
 *   um membro que o organizador escondeu.
 */
export const buildProfileEventFilter = (input: { isOwner: boolean; authenticated: boolean }): Record<string, unknown> =>
  input.isOwner
    ? { isPublished: true, isDeleted: { $ne: true }, isArchived: { $ne: true }, status: { $in: OWNER_EVENT_STATUSES } }
    : {
        ...buildPublicEventFilter({ viewer: { authenticated: input.authenticated }, mode: "list" }),
        "settings.display.showMembers": { $ne: false },
      };

/** Carrega o alvo e barra perfil privado (stats/eventos nunca saem para quem só vê o resumo). */
export const loadProfileTarget = async (username: string, viewerUid: string | undefined) => {
  const user = await findUserByUsernameLean(username);
  if (!user || user.isDeleted) throw new NotFoundError("Perfil não encontrado.");

  const access = await resolveProfileAccess(viewerUid, user);
  if (access.level === "restricted") throw new ForbiddenError("Este perfil é privado.", "PROFILE_PRIVATE");

  return {
    userId: new Types.ObjectId(String(user.id)),
    isOwner: access.isOwner,
    filter: buildProfileEventFilter({ isOwner: access.isOwner, authenticated: Boolean(viewerUid) }),
  };
};

export const getProfileStatsService = async (
  username: string,
  viewerUid: string | undefined,
): Promise<ResponseProfileStatsDto> => {
  const { userId, isOwner, filter } = await loadProfileTarget(username, viewerUid);

  const [events, evaluationEventIds, savedReports] = await Promise.all([
    aggregateProfileEventCounts(userId, filter, { ongoing: ONGOING_STATUSES, finished: EVENT_FINISHED_STATUSES }),
    findEvaluationEventIds(userId),
    isOwner ? countPersistedReportsByUser(userId) : Promise.resolve(null),
  ]);

  // Avaliação de evento cancelado nunca será feita: fica fora das "designadas".
  const visibleEventIds = await filterVisibleEventIds(evaluationEventIds, {
    $and: [filter, { status: { $ne: "cancelled" } }],
  });
  const evaluations = await aggregateProfileEvaluationStats(userId, visibleEventIds);

  return {
    events,
    // A nota que a pessoa deu é só dela: visitante (inclusive admin) não recebe.
    evaluations: isOwner ? evaluations : { ...evaluations, averageScore: null },
    reports: savedReports === null ? null : { saved: savedReports },
    isOwner,
  };
};

export const listProfileEventsService = async (
  username: string,
  viewerUid: string | undefined,
  query: ListProfileEventsQuery,
): Promise<PublicPage<ProfileEventItem>> => {
  const { userId, isOwner, filter } = await loadProfileTarget(username, viewerUid);
  const skip = (query.page - 1) * query.limit;

  const [total, rows] = await Promise.all([
    countProfileEvents(userId, filter),
    findProfileEventsPage({ userId, filter, skip, limit: query.limit }),
  ]);
  const eventIds = rows.map((row) => row._id);
  const [joinedAt, projectCounts, evaluations] = await Promise.all([
    findJoinedAtByEvent(userId, eventIds),
    countPublicProjectsByEventIds(eventIds),
    aggregateProfileEvaluationsByEvent(userId, eventIds),
  ]);

  const items = rows.map((row): ProfileEventItem => {
    const id = String(row._id);
    const evaluation = evaluations.get(id);
    return {
      id,
      slug: row.slug,
      name: row.name,
      imageUrl: row.image?.url ?? null,
      status: toPublicEventStatus(row.status),
      startDate: toIsoString(row.effectiveStartAt),
      endDate: resolvePublicEndDate(row),
      locationName: row.location?.name ?? null,
      memberCount: row.memberCount ?? 0,
      roleInEvent: row.isOrganizer ? "organizer" : "member",
      joinedAt: toIsoString(joinedAt.get(id)),
      projectCount: isOwner || row.showProjects !== false ? (projectCounts.get(id) ?? 0) : 0,
      evaluation: evaluation
        ? {
            assigned: evaluation.assigned,
            completed: evaluation.completed,
            averageScore: isOwner ? evaluation.averageScore : null,
          }
        : null,
      ...(isOwner ? { visibility: row.visibility ?? null } : {}),
    };
  });

  return buildPublicPage(items, total, query.page, query.limit);
};
