import { Types } from "mongoose";
import { ReportScheduleModel } from "../models/reportSchedule.model";
import { IReportSchedule } from "@domains/reports/models/reportSchedule.model.types";
import { UserModel } from "@domains/users/models/user.model";
import { AcademicEventModel } from "@domains/events/models/event.model";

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

/** Todas as schedules `on_event_complete` de um evento — disparo na transição in_progress -> completed. */
export const findOnEventCompleteSchedules = (eventId: string) =>
    ReportScheduleModel.find({ eventId, frequency: "on_event_complete", enabled: true }).exec();

export const findUserForAssertCanManageReports = (requesterUid: string) =>
    UserModel.findOne({ uid: requesterUid }).select("role").lean().exec();

export const findEventForCreateReportSchedule = (eventId: string) =>
    AcademicEventModel.findById(eventId).select("status").lean().exec();

export const findUserForTriggerOnEventCompleteSchedules = (createdBy: Types.ObjectId) =>
    UserModel.findById(createdBy).select("uid").lean().exec();
