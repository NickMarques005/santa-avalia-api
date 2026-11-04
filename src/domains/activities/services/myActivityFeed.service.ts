import { PipelineStage, Types } from "mongoose";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { EventActivityModel } from "../models/eventActivity.model";
import { UserActivityModel } from "../models/userActivity.model";
import { AppActivityModel } from "../models/appActivity.model";
import * as lastSeenRepo from "../repositories/activityLastSeen.repository";
import * as userActivityRepo from "../repositories/userActivity.repository";
import { Activity, ActivityEntityType, EventActivityScope } from "@app-types/features/activity/activity.types";

type ActivitySource = "event" | "user" | "app";

const MODEL_BY_SOURCE = {
  event: EventActivityModel,
  user: UserActivityModel,
  app: AppActivityModel,
};

export interface MyActivityFeedFilters {
  page?: number;
  limit?: number;
  entityFilter?: ActivityEntityType;
  search?: string;
  sort?: "recent" | "oldest";
  unreadOnly?: boolean;
  startDate?: string;
  endDate?: string;
}

export interface PagedMyActivities {
  items: Activity[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface MyActivityStats {
  total: number;
  unread: number;
  todayCount: number;
  lastActivityAt: string | null;
  byEntityType: Partial<Record<ActivityEntityType, number>>;
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Quais das 3 coleções entram na consulta, dado o filtro de entidade pedido. */
const resolveActiveSources = (entityFilter?: ActivityEntityType): ActivitySource[] => {
  if (!entityFilter) return ["event", "user", "app"];
  if (entityFilter === "user") return ["user"];
  if (entityFilter === "system") return ["app"];
  if (entityFilter === "notification") return ["app", "user"];
  // Qualquer EventActivityScope: as UserActivity vindas de notificações usam o mesmo vocabulário.
  return ["event", "user"];
};

type UnreadCtx = { lastSeenAt: Date; unmarkedActivityIds: string[] };

const buildEventMatch = (
  eventIds: string[],
  filters: MyActivityFeedFilters,
  unreadCtx?: UnreadCtx,
): Record<string, unknown> => {
  const match: Record<string, unknown> = { eventId: { $in: eventIds.map((id) => new Types.ObjectId(id)) } };
  if (filters.entityFilter && filters.entityFilter !== "user" && filters.entityFilter !== "system" && filters.entityFilter !== "notification") {
    match.scope = filters.entityFilter as EventActivityScope;
  }
  applyCommonMatch(match, filters, unreadCtx);
  return match;
};

const buildUserMatch = (
  userObjectId: string,
  filters: MyActivityFeedFilters,
): Record<string, unknown> => {
  const match: Record<string, unknown> = { userId: new Types.ObjectId(userObjectId) };
  if (filters.entityFilter) match["entity.type"] = filters.entityFilter;
  if (filters.unreadOnly) match.isRead = false;
  applyCommonMatch(match, filters);
  return match;
};

const buildAppMatch = (filters: MyActivityFeedFilters, unreadCtx?: UnreadCtx): Record<string, unknown> => {
  const match: Record<string, unknown> = {};
  if (filters.entityFilter === "system" || filters.entityFilter === "notification") {
    match["entity.type"] = filters.entityFilter;
  }
  applyCommonMatch(match, filters, unreadCtx);
  return match;
};

/** Campos comuns aos 3 matches: busca por texto, intervalo de datas e (para event/app) "só não lidas" via watermark. */
const applyCommonMatch = (
  match: Record<string, unknown>,
  filters: MyActivityFeedFilters,
  unreadCtx?: UnreadCtx,
): void => {
  if (filters.search) {
    match.message = { $regex: escapeRegExp(filters.search), $options: "i" };
  }
  if (filters.startDate || filters.endDate) {
    const createdAt: Record<string, Date> = {};
    if (filters.startDate) createdAt.$gte = new Date(filters.startDate);
    if (filters.endDate) createdAt.$lte = new Date(filters.endDate);
    match.createdAt = createdAt;
  }
  if (filters.unreadOnly && unreadCtx) {
    match.$or = [
      { createdAt: { $gt: unreadCtx.lastSeenAt } },
      { _id: { $in: unreadCtx.unmarkedActivityIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id)) } },
    ];
  }
};

const EVENT_PROJECT = {
  _id: 1,
  message: 1,
  actor: 1,
  severity: 1,
  entity: 1,
  kind: 1,
  eventId: 1,
  scope: 1,
  resources: 1,
  createdAt: 1,
  activityType: { $literal: "event" },
};

const USER_PROJECT = {
  _id: 1,
  message: 1,
  actor: 1,
  severity: 1,
  entity: 1,
  kind: 1,
  userId: 1,
  isRead: 1,
  createdAt: 1,
  activityType: { $literal: "user" },
};

const APP_PROJECT = {
  _id: 1,
  message: 1,
  severity: 1,
  entity: 1,
  kind: 1,
  createdAt: 1,
  activityType: { $literal: "app" },
};

const PROJECT_BY_SOURCE: Record<ActivitySource, Record<string, unknown>> = {
  event: EVENT_PROJECT,
  user: USER_PROJECT,
  app: APP_PROJECT,
};

const fmtMergedItem = (doc: any): Activity => {
  const base = {
    id: String(doc._id),
    message: doc.message,
    severity: doc.severity,
    createdAt: (doc.createdAt as Date).toISOString(),
    entity: doc.entity,
  };
  if (doc.activityType === "event") {
    return {
      ...base,
      activityType: "event",
      kind: doc.kind,
      scope: doc.scope,
      eventId: String(doc.eventId),
      resources: doc.resources ?? undefined,
      actor: doc.actor ?? undefined,
    };
  }
  if (doc.activityType === "user") {
    return {
      ...base,
      activityType: "user",
      kind: doc.kind,
      userId: String(doc.userId),
      isRead: doc.isRead,
      actor: doc.actor ?? undefined,
    };
  }
  return { ...base, activityType: "app", kind: doc.kind };
};

/** Eventos onde o usuário é membro — mesma fonte usada por tasks/taskQueries.service.ts. */
const getUserMemberEventIds = async (userObjectId: string): Promise<string[]> => {
  const events = await AcademicEventModel.find({ memberIds: userObjectId, isDeleted: false }).select("_id").lean();
  return events.map((e) => String(e._id));
};

const resolveGlobalUnreadCtx = async (userObjectId: string): Promise<UnreadCtx> => {
  const doc = await lastSeenRepo.findLastSeen(userObjectId, "global", undefined);
  return {
    lastSeenAt: doc ? (doc.lastSeenAt as unknown as Date) : new Date(0),
    unmarkedActivityIds: doc?.unmarkedActivityIds ?? [],
  };
};

const buildSourcePipelines = (
  sources: ActivitySource[],
  matches: Record<ActivitySource, Record<string, unknown>>,
): { source: ActivitySource; match: Record<string, unknown> }[] =>
  sources
    .filter((s) => matches[s] !== undefined)
    .map((source) => ({ source, match: matches[source] }));

/** Executa a agregação com `$unionWith` das fontes ativas — 1, 2 ou 3, sem custo condicional. */
const runMergedAggregation = async (
  activeSources: { source: ActivitySource; match: Record<string, unknown> }[],
  sortDir: 1 | -1,
  skip: number,
  limit: number,
): Promise<{ items: any[]; total: number }> => {
  if (activeSources.length === 0) return { items: [], total: 0 };

  const [first, ...rest] = activeSources;
  const baseModel = MODEL_BY_SOURCE[first.source];

  const pipeline: PipelineStage[] = [
    { $match: first.match },
    { $project: PROJECT_BY_SOURCE[first.source] },
  ];

  for (const src of rest) {
    const model = MODEL_BY_SOURCE[src.source];
    pipeline.push({
      $unionWith: {
        coll: model.collection.name,
        pipeline: [{ $match: src.match }, { $project: PROJECT_BY_SOURCE[src.source] }],
      },
    } as PipelineStage);
  }

  pipeline.push({
    $facet: {
      items: [{ $sort: { createdAt: sortDir } }, { $skip: skip }, { $limit: limit }],
      totalCount: [{ $count: "count" }],
    },
  } as PipelineStage);

  const [result] = await baseModel.aggregate(pipeline);
  return { items: result?.items ?? [], total: result?.totalCount?.[0]?.count ?? 0 };
};

export const listMyActivitiesService = async (
  actorUid: string,
  filters: MyActivityFeedFilters,
): Promise<PagedMyActivities> => {
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 20));

  const userObjectId = await resolveUserObjectId(actorUid);
  if (!userObjectId) return { items: [], total: 0, page, limit, totalPages: 0 };
  const userObjectIdStr = String(userObjectId);

  const activeSourceNames = resolveActiveSources(filters.entityFilter);
  const needsEvent = activeSourceNames.includes("event");
  const needsApp = activeSourceNames.includes("app");
  const needsGlobalUnread = filters.unreadOnly && (needsEvent || needsApp);

  const [eventIds, unreadCtx] = await Promise.all([
    needsEvent ? getUserMemberEventIds(userObjectIdStr) : Promise.resolve<string[]>([]),
    needsGlobalUnread ? resolveGlobalUnreadCtx(userObjectIdStr) : Promise.resolve(undefined),
  ]);

  const matches: Partial<Record<ActivitySource, Record<string, unknown>>> = {};
  if (needsEvent && eventIds.length > 0) matches.event = buildEventMatch(eventIds, filters, unreadCtx);
  if (activeSourceNames.includes("user")) matches.user = buildUserMatch(userObjectIdStr, filters);
  if (needsApp) matches.app = buildAppMatch(filters, unreadCtx);

  const activeSources = buildSourcePipelines(activeSourceNames, matches as Record<ActivitySource, Record<string, unknown>>);
  const sortDir: 1 | -1 = filters.sort === "oldest" ? 1 : -1;
  const skip = (page - 1) * limit;

  const { items, total } = await runMergedAggregation(activeSources, sortDir, skip, limit);

  return { items: items.map(fmtMergedItem), total, page, limit, totalPages: Math.ceil(total / limit) };
};

export const getMyActivityStatsService = async (actorUid: string): Promise<MyActivityStats> => {
  const userObjectId = await resolveUserObjectId(actorUid);
  if (!userObjectId) {
    return { total: 0, unread: 0, todayCount: 0, lastActivityAt: null, byEntityType: {} };
  }
  const userObjectIdStr = String(userObjectId);

  const eventIds = await getUserMemberEventIds(userObjectIdStr);
  const unreadCtx = await resolveGlobalUnreadCtx(userObjectIdStr);

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const eventMatch = eventIds.length ? { eventId: { $in: eventIds.map((id) => new Types.ObjectId(id)) } } : null;
  const unreadEventMatch = eventMatch
    ? {
        ...eventMatch,
        $or: [
          { createdAt: { $gt: unreadCtx.lastSeenAt } },
          {
            _id: {
              $in: unreadCtx.unmarkedActivityIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id)),
            },
          },
        ],
      }
    : null;
  const unreadAppMatch = {
    $or: [
      { createdAt: { $gt: unreadCtx.lastSeenAt } },
      {
        _id: {
          $in: unreadCtx.unmarkedActivityIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id)),
        },
      },
    ],
  };

  const [
    eventScopeRows,
    eventTotal,
    eventUnread,
    eventToday,
    userTypeRows,
    userUnread,
    appTypeRows,
    appTotal,
    appUnread,
    latestEvent,
    latestUser,
    latestApp,
  ] = await Promise.all([
    eventMatch ? EventActivityModel.aggregate([{ $match: eventMatch }, { $group: { _id: "$scope", count: { $sum: 1 } } }]) : Promise.resolve([]),
    eventMatch ? EventActivityModel.countDocuments(eventMatch) : Promise.resolve(0),
    unreadEventMatch ? EventActivityModel.countDocuments(unreadEventMatch) : Promise.resolve(0),
    eventMatch ? EventActivityModel.countDocuments({ ...eventMatch, createdAt: { $gte: startOfToday } }) : Promise.resolve(0),
    UserActivityModel.aggregate([{ $match: { userId: userObjectId } }, { $group: { _id: "$entity.type", count: { $sum: 1 } } }]),
    UserActivityModel.countDocuments({ userId: userObjectId, isRead: false }),
    AppActivityModel.aggregate([{ $group: { _id: "$entity.type", count: { $sum: 1 } } }]),
    AppActivityModel.countDocuments({}),
    AppActivityModel.countDocuments(unreadAppMatch),
    eventMatch ? EventActivityModel.findOne(eventMatch).sort({ createdAt: -1 }).select("createdAt").lean() : Promise.resolve(null),
    UserActivityModel.findOne({ userId: userObjectId }).sort({ createdAt: -1 }).select("createdAt").lean(),
    AppActivityModel.findOne({}).sort({ createdAt: -1 }).select("createdAt").lean(),
  ]);

  const byEntityType: Partial<Record<ActivityEntityType, number>> = {};
  const addCount = (type: ActivityEntityType, count: number) => {
    byEntityType[type] = (byEntityType[type] ?? 0) + count;
  };
  let userTotal = 0;
  for (const row of eventScopeRows as { _id: EventActivityScope; count: number }[]) addCount(row._id, row.count);
  for (const row of appTypeRows as { _id: "system" | "notification"; count: number }[]) addCount(row._id, row.count);
  // UserActivity entra por entity.type (notificações herdam o tipo do domínio de origem).
  for (const row of userTypeRows as { _id: ActivityEntityType; count: number }[]) {
    addCount(row._id, row.count);
    userTotal += row.count;
  }

  const latestTimestamps = [latestEvent, latestUser, latestApp]
    .filter((d): d is NonNullable<typeof d> => !!d)
    .map((d) => (d.createdAt as Date).getTime());
  const lastActivityAt = latestTimestamps.length ? new Date(Math.max(...latestTimestamps)).toISOString() : null;

  return {
    total: eventTotal + userTotal + appTotal,
    unread: eventUnread + userUnread + appUnread,
    todayCount: eventToday, // UserActivity/AppActivity "hoje" ainda não entram — ver nota no RDN de sincronização
    lastActivityAt,
    byEntityType,
  };
};

export const markUserActivityReadService = async (
  actorUid: string,
  activityId: string,
  read: boolean,
): Promise<Activity | null> => {
  const userObjectId = await resolveUserObjectId(actorUid);
  if (!userObjectId) return null;
  const updated = await userActivityRepo.setUserActivityRead(String(userObjectId), activityId, read);
  if (!updated) return null;
  return fmtMergedItem({ ...updated, activityType: "user" });
};
