import { HttpError } from "@utils/errors";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { EventActivityModel } from "../models/eventActivity.model";
import { AppActivityModel } from "../models/appActivity.model";
import { UserActivityModel } from "../models/userActivity.model";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import * as lastSeenRepo from "../repositories/activityLastSeen.repository";
import * as userActivityRepo from "../repositories/userActivity.repository";
import { ActivityLastSeen, ActivityLastSeenScope } from "@app-types/features/activity/activityLastSeen.types";

export class ActivityAccessError extends HttpError {
  constructor(message: string, statusCode = 403) {
    super(message, statusCode);
  }
}

/** Eventos onde o usuário é membro — mesma fonte usada por tasks/taskQueries.service.ts. */
const getUserMemberEventIds = async (userObjectId: string): Promise<string[]> => {
  const events = await AcademicEventModel.find({ memberIds: userObjectId, isDeleted: false }).select("_id").lean();
  return events.map((e) => String(e._id));
};

const assertScopeAccess = async (
  userObjectId: string,
  scope: ActivityLastSeenScope,
  eventId?: string,
): Promise<void> => {
  if (scope !== "event") return;
  if (!eventId) throw new ActivityAccessError("eventId obrigatório para scope 'event'.", 400);
  const event = await AcademicEventModel.findOne({ _id: eventId, memberIds: userObjectId, isDeleted: false })
    .select("_id")
    .lean();
  if (!event) throw new ActivityAccessError("Acesso restrito a membros do evento.", 403);
};

/**
 * Garante que a atividade referenciada é visível para o usuário no scope
 * informado, e resolve seu `createdAt` real (nunca confia no valor do
 * cliente). `ActivityLastSeen` só cobre EventActivity/AppActivity — os dois
 * tipos multi-leitor. UserActivity tem `isRead` próprio (1 leitor só) e é
 * rejeitada aqui de propósito (ver `markUserActivityReadService`/PATCH
 * `/activities/mine/:id/read`, o endpoint correto pra ela).
 */
const assertActivityAccess = async (
  userObjectId: string,
  scope: ActivityLastSeenScope,
  eventId: string | undefined,
  activityId: string,
): Promise<Date> => {
  const eventActivity = await EventActivityModel.findById(activityId).select("eventId createdAt").lean();
  if (eventActivity) {
    const activityEventId = String(eventActivity.eventId);
    if (scope === "event") {
      if (activityEventId !== eventId) throw new ActivityAccessError("Atividade não pertence a este evento.", 400);
    } else {
      const memberEventIds = await getUserMemberEventIds(userObjectId);
      if (!memberEventIds.includes(activityEventId)) throw new ActivityAccessError("Sem acesso a esta atividade.", 403);
    }
    return eventActivity.createdAt as Date;
  }

  const appActivity = await AppActivityModel.findById(activityId).select("createdAt").lean();
  if (appActivity) {
    if (scope === "event") throw new ActivityAccessError("Atividade não pertence a este evento.", 400);
    return appActivity.createdAt as Date;
  }

  const userActivity = await UserActivityModel.findById(activityId).select("_id").lean();
  if (userActivity) {
    throw new ActivityAccessError(
      "UserActivity usa isRead próprio, não ActivityLastSeen — use PATCH /activities/mine/:id/read.",
      400,
    );
  }

  throw new ActivityAccessError("Atividade não encontrada.", 404);
};

const fmtLastSeen = (
  doc: any,
  userUid: string,
  scope: ActivityLastSeenScope,
  eventId?: string,
): ActivityLastSeen => ({
  id: doc ? String(doc._id) : "",
  userId: userUid,
  scope,
  eventId,
  lastSeenAt: (doc?.lastSeenAt ? new Date(doc.lastSeenAt) : new Date(0)).toISOString(),
  lastSeenActivityId: doc?.lastSeenActivityId ? String(doc.lastSeenActivityId) : undefined,
  unmarkedActivityIds: doc?.unmarkedActivityIds ?? [],
  readActivityIds: doc?.readActivityIds ?? [],
});

const requireUserObjectId = async (actorUid: string): Promise<string> => {
  const userObjectId = await resolveUserObjectId(actorUid);
  if (!userObjectId) throw new ActivityAccessError("Usuário não encontrado.", 404);
  return String(userObjectId);
};

export const getLastSeenService = async (
  actorUid: string,
  scope: ActivityLastSeenScope,
  eventId?: string,
): Promise<ActivityLastSeen> => {
  const userObjectId = await requireUserObjectId(actorUid);
  await assertScopeAccess(userObjectId, scope, eventId);
  const doc = await lastSeenRepo.findLastSeen(userObjectId, scope, eventId);
  return fmtLastSeen(doc, actorUid, scope, eventId);
};

export const markSeenUpToService = async (
  actorUid: string,
  scope: ActivityLastSeenScope,
  eventId: string | undefined,
  activityId: string,
): Promise<ActivityLastSeen> => {
  const userObjectId = await requireUserObjectId(actorUid);
  await assertScopeAccess(userObjectId, scope, eventId);
  const createdAt = await assertActivityAccess(userObjectId, scope, eventId, activityId);
  const doc = await lastSeenRepo.markSeenUpTo(userObjectId, scope, eventId, activityId, createdAt);
  return fmtLastSeen(doc, actorUid, scope, eventId);
};

/**
 * Watermark avança para a atividade mais recente visível no escopo —
 * calculado no servidor, nunca confia no cliente. Em `scope:"global"`,
 * também considera AppActivity (broadcast, sem eventId) e cascade para
 * `UserActivity.isRead` — um único botão "marcar tudo como lido" cobre os
 * 3 tipos, ainda que a leitura de cada um viva em mecanismos diferentes.
 */
export const markAllSeenService = async (
  actorUid: string,
  scope: ActivityLastSeenScope,
  eventId?: string,
): Promise<ActivityLastSeen> => {
  const userObjectId = await requireUserObjectId(actorUid);
  await assertScopeAccess(userObjectId, scope, eventId);

  const eventIds = scope === "event" ? [eventId as string] : await getUserMemberEventIds(userObjectId);
  const [latestEvent, latestApp] = await Promise.all([
    eventIds.length
      ? EventActivityModel.findOne({ eventId: { $in: eventIds } }).sort({ createdAt: -1 }).select("createdAt").lean()
      : null,
    scope === "global" ? AppActivityModel.findOne({}).sort({ createdAt: -1 }).select("createdAt").lean() : null,
  ]);

  const candidates = [latestEvent?.createdAt, latestApp?.createdAt].filter((d): d is Date => !!d);
  const lastSeenAt = candidates.length ? new Date(Math.max(...candidates.map((d) => d.getTime()))) : new Date();

  const [doc] = await Promise.all([
    lastSeenRepo.markAllSeen(userObjectId, scope, eventId, lastSeenAt),
    scope === "global" ? userActivityRepo.markAllUserActivityRead(userObjectId) : Promise.resolve(null),
  ]);
  return fmtLastSeen(doc, actorUid, scope, eventId);
};

/** Marca uma única atividade como lida, sem avançar o watermark — ao
 * contrário de `markSeenUpToService`, não afeta nenhuma outra atividade. */
export const markSingleReadService = async (
  actorUid: string,
  scope: ActivityLastSeenScope,
  eventId: string | undefined,
  activityId: string,
): Promise<ActivityLastSeen> => {
  const userObjectId = await requireUserObjectId(actorUid);
  await assertScopeAccess(userObjectId, scope, eventId);
  await assertActivityAccess(userObjectId, scope, eventId, activityId);
  const doc = await lastSeenRepo.markSingleRead(userObjectId, scope, eventId, activityId);
  return fmtLastSeen(doc, actorUid, scope, eventId);
};

export const toggleUnmarkedService = async (
  actorUid: string,
  scope: ActivityLastSeenScope,
  eventId: string | undefined,
  activityId: string,
): Promise<ActivityLastSeen> => {
  const userObjectId = await requireUserObjectId(actorUid);
  await assertScopeAccess(userObjectId, scope, eventId);
  await assertActivityAccess(userObjectId, scope, eventId, activityId);
  const doc = await lastSeenRepo.toggleUnmarked(userObjectId, scope, eventId, activityId);
  return fmtLastSeen(doc, actorUid, scope, eventId);
};
