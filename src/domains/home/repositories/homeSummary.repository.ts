// Consultas usadas por homeSummary.service (extraídas do service: só acesso a dados, sem regra).
import { AcademicEventModel } from "@domains/events/models/event.model";
import type { Types } from "mongoose";
import { FormModel } from "@domains/forms/models/form.model";

export const countEventsForEventsCard = (draftFilter: { organizerIds: Types.ObjectId; isPublished: boolean; isDeleted: { $ne: boolean; }; isArchived: { $ne: boolean; }; }) =>
    AcademicEventModel.countDocuments(draftFilter).exec();

export const findEventForEventsCard = (draftFilter: { organizerIds: Types.ObjectId; isPublished: boolean; isDeleted: { $ne: boolean; }; isArchived: { $ne: boolean; }; }) =>
    AcademicEventModel.findOne(draftFilter).sort({ updatedAt: -1 }).select("name").lean().exec();

export const countFormsForEvaluationsCard = (formFilter: { type: string; ownerId: Types.ObjectId; status: { $ne: string; }; }) =>
    FormModel.countDocuments(formFilter).exec();

export const findFormForEvaluationsCard = (formFilter: { type: string; ownerId: Types.ObjectId; status: { $ne: string; }; }) =>
    FormModel.findOne(formFilter).sort({ updatedAt: -1 }).select("title").lean().exec();
