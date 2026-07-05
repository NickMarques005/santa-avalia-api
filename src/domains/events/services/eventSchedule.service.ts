import { Types } from "mongoose";
import { BadRequestError, NotFoundError, ConflictError } from "@utils/errors";
import { EventSchedule, EventScheduleStatus } from "@app-types/features/schedule/eventSchedule.types";
import { EventScheduleRepository } from "../repositories/eventSchedule.repository";
import { generateSchedulesForEvent } from "../helpers/generateScheduleForEvents";
import { UpdateScheduleInput } from "../dtos/eventSchedule.dto";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { AcademicEventModel } from "../models/event.model";

const fmt = <T = EventSchedule>(doc: unknown): T =>
  formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as T;

export const listSchedulesService = async (opts: {
  eventId: string;
  status?: EventScheduleStatus;
  page?: number;
  limit?: number;
}): Promise<{ items: EventSchedule[]; total: number; page: number; limit: number; totalPages: number }> => {
  if (!Types.ObjectId.isValid(opts.eventId)) throw new BadRequestError("eventId inválido.");
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, opts.limit ?? 20);
  const result = await EventScheduleRepository.findPaged({ ...opts, page, limit });
  return { ...result, items: result.items.map((s) => fmt(s)) };
};

export const getScheduleByIdService = async (
  eventId: string,
  scheduleId: string,
): Promise<EventSchedule> => {
  if (!Types.ObjectId.isValid(scheduleId)) throw new BadRequestError("ID inválido.");
  const schedule = await EventScheduleRepository.findById(scheduleId);
  if (!schedule) throw new NotFoundError("Agendamento não encontrado.");
  if (schedule.eventId?.toString() !== eventId) throw new NotFoundError("Agendamento não encontrado neste evento.");
  return fmt(schedule);
};

export const generateSchedulesService = async (
  eventId: string,
  windowStart: string,
  windowEnd: string,
): Promise<EventSchedule[]> => {
  if (!Types.ObjectId.isValid(eventId)) throw new BadRequestError("eventId inválido.");

  const event = await AcademicEventModel.findById(eventId).exec();
  if (!event) throw new NotFoundError("Evento não encontrado.");

  if (!event.period?.slots?.length) {
    throw new BadRequestError("Evento não possui slots configurados no período.");
  }

  const created = await generateSchedulesForEvent(event, windowStart, windowEnd);
  return created.map((s) => fmt(s));
};

export const updateScheduleService = async (
  eventId: string,
  scheduleId: string,
  updates: UpdateScheduleInput,
): Promise<EventSchedule> => {
  if (!Types.ObjectId.isValid(scheduleId)) throw new BadRequestError("ID inválido.");

  const existing = await EventScheduleRepository.findById(scheduleId);
  if (!existing) throw new NotFoundError("Agendamento não encontrado.");
  if (existing.eventId?.toString() !== eventId) throw new NotFoundError("Agendamento não encontrado neste evento.");

  const updated = await EventScheduleRepository.updateById(scheduleId, updates as any);
  if (!updated) throw new NotFoundError("Agendamento não encontrado.");
  return fmt(updated);
};

export const cancelScheduleService = async (
  eventId: string,
  scheduleId: string,
): Promise<EventSchedule> => {
  if (!Types.ObjectId.isValid(scheduleId)) throw new BadRequestError("ID inválido.");

  const existing = await EventScheduleRepository.findById(scheduleId);
  if (!existing) throw new NotFoundError("Agendamento não encontrado.");
  if (existing.eventId?.toString() !== eventId) throw new NotFoundError("Agendamento não encontrado neste evento.");
  if (existing.status === "cancelled") throw new ConflictError("Agendamento já está cancelado.");

  const updated = await EventScheduleRepository.updateStatus(scheduleId, "cancelled");
  if (!updated) throw new NotFoundError("Agendamento não encontrado.");
  return fmt(updated);
};

export const deleteScheduleService = async (
  eventId: string,
  scheduleId: string,
): Promise<EventSchedule | null> => {
  if (!Types.ObjectId.isValid(scheduleId)) throw new BadRequestError("ID inválido.");

  const existing = await EventScheduleRepository.findById(scheduleId);
  if (!existing) throw new NotFoundError("Agendamento não encontrado.");
  if (existing.eventId?.toString() !== eventId) throw new NotFoundError("Agendamento não encontrado neste evento.");

  const deleted = await EventScheduleRepository.deleteById(scheduleId);
  return deleted ? fmt(deleted) : null;
};

export const EventScheduleService = {
  listSchedulesService,
  getScheduleByIdService,
  generateSchedulesService,
  updateScheduleService,
  cancelScheduleService,
  deleteScheduleService,
};
