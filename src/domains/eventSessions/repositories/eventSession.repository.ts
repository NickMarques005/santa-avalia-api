import { Types } from "mongoose";
import EventSessionModel from "../models/eventSession.model";
import { IEventSession } from "@domains/eventSessions/models/eventSession.model.types";
import { EventSessionStatus } from "../dtos/eventSession.dto";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { ProjectModel } from "@domains/projects/models/project.model";

export const createEventSession = (data: Partial<IEventSession> & { eventId: Types.ObjectId }) =>
  EventSessionModel.create(data);

export const insertManyEventSessions = (docs: Array<Partial<IEventSession>>) =>
  docs.length ? EventSessionModel.insertMany(docs) : Promise.resolve([]);

export const findEventSessionById = (id: string) => EventSessionModel.findById(id);

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Mesma comparação naive (sem timezone) usada em `getSessionStatus.helper.ts` no frontend. */
const statusMatch = (status: EventSessionStatus, now: Date) => {
  switch (status) {
    case "upcoming":
      return { startsAt: { $gt: now } };
    case "ongoing":
      return { startsAt: { $lte: now }, endsAt: { $gte: now } };
    case "ended":
      return { endsAt: { $lt: now } };
  }
};

export const findEventSessionsPaged = async (opts: {
  eventId: string;
  page: number;
  limit: number;
  search?: string;
  status?: EventSessionStatus;
  /** true = só desatualizadas; false = só as atuais; ausente = todas. */
  orphaned?: boolean;
}) => {
  const { eventId, page, limit, search, status, orphaned } = opts;
  const skip = (page - 1) * limit;
  const now = new Date();
  const baseQuery = { eventId: new Types.ObjectId(eventId) };

  const conditions: Record<string, unknown>[] = [baseQuery];
  if (search) {
    const regex = new RegExp(escapeRegExp(search), "i");
    conditions.push({ $or: [{ title: regex }, { description: regex }, { location: regex }] });
  }
  if (status) {
    conditions.push(statusMatch(status, now));
  }
  if (orphaned !== undefined) {
    // `$ne: true` (e não `false`) — documentos antigos podem não ter o campo gravado.
    conditions.push(orphaned ? { orphaned: true } : { orphaned: { $ne: true } });
  }
  const filterQuery = conditions.length > 1 ? { $and: conditions } : baseQuery;

  const [items, total, countsAgg] = await Promise.all([
    EventSessionModel.find(filterQuery).sort({ startsAt: 1 }).skip(skip).limit(limit).lean().exec(),
    EventSessionModel.countDocuments(filterQuery).exec(),
    EventSessionModel.aggregate([
      { $match: baseQuery },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          upcoming: { $sum: { $cond: [{ $gt: ["$startsAt", now] }, 1, 0] } },
          ongoing: {
            $sum: {
              $cond: [{ $and: [{ $lte: ["$startsAt", now] }, { $gte: ["$endsAt", now] }] }, 1, 0],
            },
          },
          ended: { $sum: { $cond: [{ $lt: ["$endsAt", now] }, 1, 0] } },
          orphaned: { $sum: { $cond: [{ $eq: ["$orphaned", true] }, 1, 0] } },
        },
      },
    ]).exec(),
  ]);

  const countsResult = countsAgg[0];
  const counts = {
    total: countsResult?.total ?? 0,
    upcoming: countsResult?.upcoming ?? 0,
    ongoing: countsResult?.ongoing ?? 0,
    ended: countsResult?.ended ?? 0,
    orphaned: countsResult?.orphaned ?? 0,
  };

  return { items, total, page, limit, totalPages: Math.ceil(total / limit), counts };
};

/** Todas as sessões do evento — usado pela reconciliação ao regenerar. */
export const findAllEventSessionsByEventId = (eventId: string) =>
  EventSessionModel.find({ eventId: new Types.ObjectId(eventId) }).exec();

export const countEventSessionsByEventId = (eventId: string) =>
  EventSessionModel.countDocuments({ eventId: new Types.ObjectId(eventId) }).exec();

/** Sessões desatualizadas do evento (só o necessário para a prontidão de publicação). */
export const findOrphanedEventSessionsByEventId = (eventId: string) =>
  EventSessionModel.find({ eventId: new Types.ObjectId(eventId), orphaned: true })
    .select("title date startsAt")
    .sort({ startsAt: 1 })
    .lean()
    .exec();

export const findEventSessionsByIds = (ids: Array<string | Types.ObjectId>) =>
  ids.length ? EventSessionModel.find({ _id: { $in: ids } }).lean().exec() : Promise.resolve([]);

export const updateEventSessionById = (id: string, updates: Partial<IEventSession>) =>
  EventSessionModel.findByIdAndUpdate(id, { $set: updates }, { new: true });

export const markEventSessionsOrphaned = (ids: Array<string | Types.ObjectId>) =>
  ids.length
    ? EventSessionModel.updateMany({ _id: { $in: ids } }, { $set: { orphaned: true } }).exec()
    : Promise.resolve(undefined);

export const deleteEventSessionById = (id: string) => EventSessionModel.findByIdAndDelete(id);

export const deleteEventSessionsByIds = (ids: Array<string | Types.ObjectId>) =>
  ids.length ? EventSessionModel.deleteMany({ _id: { $in: ids } }).exec() : Promise.resolve(undefined);

/** Zera os marcos de atividade das sessões (evento reaberto). */
export const resetSessionActivityByEvent = (eventId: Types.ObjectId) =>
  EventSessionModel.updateMany({ eventId }, { $set: { startedActivityAt: null, completedActivityAt: null } }).exec();

export const EventSessionRepository = {
  create: createEventSession,
  insertMany: insertManyEventSessions,
  findById: findEventSessionById,
  findPaged: findEventSessionsPaged,
  findAllByEventId: findAllEventSessionsByEventId,
  countByEventId: countEventSessionsByEventId,
  findOrphanedByEventId: findOrphanedEventSessionsByEventId,
  findByIds: findEventSessionsByIds,
  updateById: updateEventSessionById,
  markOrphaned: markEventSessionsOrphaned,
  deleteById: deleteEventSessionById,
  deleteManyByIds: deleteEventSessionsByIds,
};

export const findEventForAssertLiveSessionLinkAllowed = (eventId: string) =>
    AcademicEventModel.findById(eventId).select("status").lean();

export const existsProjectForAssertLiveSessionLinkAllowed = (projectIds: string[]) =>
    ProjectModel.exists({ _id: { $in: projectIds }, isPublished: true });

export const updateEventSessionForRun = (sessionId: Types.ObjectId, marker: string, now: Date) =>
    EventSessionModel.findOneAndUpdate({ _id: sessionId, [marker]: null }, { $set: { [marker]: now } }).lean().exec();

export const updateEventSessionForRun2 = (sessionId: Types.ObjectId, marker: string) =>
    EventSessionModel.updateOne({ _id: sessionId }, { $set: { [marker]: null } }).exec();
