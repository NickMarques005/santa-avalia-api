import { Types } from "mongoose";
import { ReportScheduleModel } from "../models/reportSchedule.model";
import { IReportSchedule } from "@app-types/models/reportSchedule.model.types";

export const createReportSchedule = (payload: Partial<IReportSchedule> & { createdBy?: Types.ObjectId | null }) =>
    ReportScheduleModel.create(payload);

export const findReportScheduleById = (id: string) => ReportScheduleModel.findById(id);

/** `createdBy` é o `_id` (ObjectId) do usuário — NÃO o uid do Firebase (o cast do Mongoose estoura com o uid). */
export const findReportSchedulesByOwner = (createdBy: Types.ObjectId, eventId?: string) =>
    ReportScheduleModel.find({ createdBy, ...(eventId ? { eventId: new Types.ObjectId(eventId) } : {}) })
        .sort({ createdAt: -1 })
        .lean()
        .exec();

export const updateReportSchedule = (id: string, updates: Partial<IReportSchedule>) =>
    ReportScheduleModel.findByIdAndUpdate(id, { $set: updates }, { new: true }).exec();

export const deleteReportSchedule = (id: string) => ReportScheduleModel.findByIdAndDelete(id).exec();

/** Filtro exato do job `check-report-schedules`, a cada 5 min (RDN §9). */
export const findDueReportSchedules = (now: Date) =>
    ReportScheduleModel.find({ nextRunAt: { $lte: now }, enabled: true }).exec();

/** Todas as schedules `on_event_complete` de um evento — disparo na transição in_progress -> completed (RDN §9). */
export const findOnEventCompleteSchedules = (eventId: string) =>
    ReportScheduleModel.find({ eventId, frequency: "on_event_complete", enabled: true }).exec();
