import { Types } from "mongoose";
import { ActivityLastSeenModel } from "../models/activityLastSeen.model";
import { ActivityLastSeenScope } from "@app-types/features/activity/activityLastSeen.types";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { EventActivityModel } from "../models/eventActivity.model";
import { AppActivityModel } from "../models/appActivity.model";
import { UserActivityModel } from "../models/userActivity.model";

const buildQuery = (userId: string, scope: ActivityLastSeenScope, eventId?: string) => ({
  userId,
  scope,
  eventId: scope === "event" ? eventId : null,
});

export const findLastSeen = async (userId: string, scope: ActivityLastSeenScope, eventId?: string) => {
  return ActivityLastSeenModel.findOne(buildQuery(userId, scope, eventId)).lean();
};

/**
 * Avança o watermark para `lastSeenAt` (nunca retrocede — `$max` é atômico)
 * e remove `activityId` das exceções pontuais, se estava lá.
 */
export const markSeenUpTo = async (
  userId: string,
  scope: ActivityLastSeenScope,
  eventId: string | undefined,
  activityId: string,
  lastSeenAt: Date,
) => {
  return ActivityLastSeenModel.findOneAndUpdate(
    buildQuery(userId, scope, eventId),
    {
      $max: { lastSeenAt },
      $set: { lastSeenActivityId: new Types.ObjectId(activityId) },
      $pull: { unmarkedActivityIds: activityId },
    },
    { upsert: true, new: true },
  );
};

/** Avança o watermark até `lastSeenAt` (calculado no service) e limpa as exceções. */
export const markAllSeen = async (
  userId: string,
  scope: ActivityLastSeenScope,
  eventId: string | undefined,
  lastSeenAt: Date,
) => {
  return ActivityLastSeenModel.findOneAndUpdate(
    buildQuery(userId, scope, eventId),
    { $max: { lastSeenAt }, $set: { unmarkedActivityIds: [], readActivityIds: [] } },
    { upsert: true, new: true },
  );
};

/**
 * Marca só `activityId` como lida, sem mexer no watermark — ao contrário de
 * `markSeenUpTo`, não afeta nenhuma outra atividade. Espelha `toggleUnmarked`
 * mas na direção oposta (exceção "lida" acima do watermark, em vez de
 * exceção "não lida" abaixo dele).
 */
export const markSingleRead = async (
  userId: string,
  scope: ActivityLastSeenScope,
  eventId: string | undefined,
  activityId: string,
) => {
  return ActivityLastSeenModel.findOneAndUpdate(
    buildQuery(userId, scope, eventId),
    {
      $addToSet: { readActivityIds: activityId },
      $pull: { unmarkedActivityIds: activityId },
      $setOnInsert: { lastSeenAt: new Date(0) },
    },
    { upsert: true, new: true },
  );
};

/** Alterna `activityId` dentro/fora de `unmarkedActivityIds` (exceção pontual ao watermark). */
export const toggleUnmarked = async (
  userId: string,
  scope: ActivityLastSeenScope,
  eventId: string | undefined,
  activityId: string,
) => {
  const query = buildQuery(userId, scope, eventId);
  const existing = await ActivityLastSeenModel.findOne(query).lean();
  const isMarkedUnread = existing?.unmarkedActivityIds?.includes(activityId) ?? false;

  const update = isMarkedUnread
    ? { $pull: { unmarkedActivityIds: activityId } }
    : {
        $addToSet: { unmarkedActivityIds: activityId },
        $pull: { readActivityIds: activityId },
        $setOnInsert: { lastSeenAt: new Date(0) },
      };

  return ActivityLastSeenModel.findOneAndUpdate(query, update, { upsert: true, new: true });
};

export const findEventsForUserMemberEventIds = (userObjectId: string) =>
    AcademicEventModel.find({ memberIds: userObjectId, isDeleted: false }).select("_id").lean();

export const findEventForAssertScopeAccess = (eventId: string, userObjectId: string) =>
    AcademicEventModel.findOne({ _id: eventId, memberIds: userObjectId, isDeleted: false })
        .select("_id")
        .lean();

export const findEventActivityForAssertActivityAccess = (activityId: string) =>
    EventActivityModel.findById(activityId).select("eventId createdAt").lean();

export const findAppActivityForAssertActivityAccess = (activityId: string) =>
    AppActivityModel.findById(activityId).select("createdAt").lean();

export const findUserActivityForAssertActivityAccess = (activityId: string) =>
    UserActivityModel.findById(activityId).select("_id").lean();

export const findEventActivityForMarkAllSeen = (eventIds: string[]) =>
    EventActivityModel.findOne({ eventId: { $in: eventIds } }).sort({ createdAt: -1 }).select("createdAt").lean();

export const findAppActivityForMarkAllSeen = () =>
    AppActivityModel.findOne({}).sort({ createdAt: -1 }).select("createdAt").lean();
