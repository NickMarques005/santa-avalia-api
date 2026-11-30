// Consultas usadas por myActivityFeed.service (extraídas do service: só acesso a dados, sem regra).
import { AcademicEventModel } from "@domains/events/models/event.model";
import { EventActivityModel } from "../models/eventActivity.model";
import type { Types } from "mongoose";
import { UserActivityModel } from "../models/userActivity.model";
import { AppActivityModel } from "../models/appActivity.model";
import type { PipelineStage } from "mongoose";

export const findEventsForUserMemberEventIds = (userObjectId: string) =>
    AcademicEventModel.find({ memberIds: userObjectId, isDeleted: false }).select("_id").lean();

export const aggregateEventActivitiesForMyActivityStats = (eventMatch: { eventId: { $in: Types.ObjectId[]; }; }) =>
    EventActivityModel.aggregate([{ $match: eventMatch }, { $group: { _id: "$scope", count: { $sum: 1 } } }]);

export const countEventActivitiesForMyActivityStats = (eventMatch: { eventId: { $in: Types.ObjectId[]; }; }) =>
    EventActivityModel.countDocuments(eventMatch);

export const countEventActivitiesForMyActivityStats2 = (unreadEventMatch: { $or: ({ createdAt: { $gt: Date; }; _id?: undefined; } | { _id: { $in: Types.ObjectId[]; }; createdAt?: undefined; })[]; eventId: { $in: Types.ObjectId[]; }; }) =>
    EventActivityModel.countDocuments(unreadEventMatch);

export const countEventActivitiesForMyActivityStats3 = (eventMatch: { eventId: { $in: Types.ObjectId[]; }; }, startOfToday: Date) =>
    EventActivityModel.countDocuments({ ...eventMatch, createdAt: { $gte: startOfToday } });

export const aggregateUserActivitiesForMyActivityStats = (userObjectId: Types.ObjectId) =>
    UserActivityModel.aggregate([{ $match: { userId: userObjectId } }, { $group: { _id: "$entity.type", count: { $sum: 1 } } }]);

export const countUserActivitiesForMyActivityStats = (userObjectId: Types.ObjectId) =>
    UserActivityModel.countDocuments({ userId: userObjectId, isRead: false });

export const aggregateAppActivitiesForMyActivityStats = () =>
    AppActivityModel.aggregate([{ $group: { _id: "$entity.type", count: { $sum: 1 } } }]);

export const countAppActivitiesForMyActivityStats = () =>
    AppActivityModel.countDocuments({});

export const countAppActivitiesForMyActivityStats2 = (unreadAppMatch: { $or: ({ createdAt: { $gt: Date; }; _id?: undefined; } | { _id: { $in: Types.ObjectId[]; }; createdAt?: undefined; })[]; }) =>
    AppActivityModel.countDocuments(unreadAppMatch);

export const findEventActivityForMyActivityStats = (eventMatch: { eventId: { $in: Types.ObjectId[]; }; }) =>
    EventActivityModel.findOne(eventMatch).sort({ createdAt: -1 }).select("createdAt").lean();

export const findUserActivityForMyActivityStats = (userObjectId: Types.ObjectId) =>
    UserActivityModel.findOne({ userId: userObjectId }).sort({ createdAt: -1 }).select("createdAt").lean();

export const findAppActivityForMyActivityStats = () =>
    AppActivityModel.findOne({}).sort({ createdAt: -1 }).select("createdAt").lean();

// ---- feed mesclado (3 coleções de atividade) ----
export type ActivitySource = "event" | "user" | "app";

const MODEL_BY_SOURCE = {
  event: EventActivityModel,
  user: UserActivityModel,
  app: AppActivityModel,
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


/** Executa a agregação com `$unionWith` das fontes ativas — 1, 2 ou 3, sem custo condicional. */
export const runMergedAggregation = async (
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
