import { FilterQuery, Types } from "mongoose";
import EventScheduleModel from "../models/eventSchedule.model";
import { EventScheduleDocument, EventScheduleStatus } from "@app-types/models/event.model.types";

export const createSchedule = async (data: Partial<EventScheduleDocument>) => {
  return EventScheduleModel.create(data);
};

export const findScheduleById = async (id: string | Types.ObjectId) => {
  return EventScheduleModel.findById(id).lean().exec();
};

export const findSchedulesPaged = async (opts: {
  eventId: string;
  status?: EventScheduleStatus;
  page?: number;
  limit?: number;
}) => {
  const { eventId, status, page = 1, limit = 20 } = opts;
  const skip = (page - 1) * limit;

  const query: FilterQuery<EventScheduleDocument> = { eventId: new Types.ObjectId(eventId) };
  if (status) query.status = status;

  const [items, total] = await Promise.all([
    EventScheduleModel.find(query).sort({ startsAt: 1 }).skip(skip).limit(limit).lean().exec(),
    EventScheduleModel.countDocuments(query).exec(),
  ]);

  return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
};

export const updateScheduleById = async (
  id: string,
  update: Partial<EventScheduleDocument>,
) => {
  return EventScheduleModel.findByIdAndUpdate(id, { $set: update }, { new: true }).lean().exec();
};

export const updateScheduleStatus = async (id: string, status: EventScheduleStatus) => {
  return EventScheduleModel.findByIdAndUpdate(
    id,
    { $set: { status } },
    { new: true },
  ).lean().exec();
};

export const deleteScheduleById = async (id: string) => {
  return EventScheduleModel.findByIdAndDelete(id).lean().exec();
};

export const deleteSchedulesByEventId = async (eventId: string) => {
  return EventScheduleModel.deleteMany({ eventId: new Types.ObjectId(eventId) }).exec();
};

export const EventScheduleRepository = {
  create: createSchedule,
  findById: findScheduleById,
  findPaged: findSchedulesPaged,
  updateById: updateScheduleById,
  updateStatus: updateScheduleStatus,
  deleteById: deleteScheduleById,
  deleteByEventId: deleteSchedulesByEventId,
};
