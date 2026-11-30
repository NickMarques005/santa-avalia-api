// Consultas usadas por presentationHome.service (extraídas do service: só acesso a dados, sem regra).
import { PresentationProjectModel } from "../models/presentationProject.model";
import type { Types } from "mongoose";
import { FormModel } from "@domains/forms/models/form.model";
import { PresentationModel } from "../models/presentation.model";

export const findPresentationProjectsForReadinessOf = (docId: any) =>
    PresentationProjectModel.find({ presentationId: docId }).select("formIds").lean().exec();

export const findPresentationProjectsForCountOutdatedForms = (presentationId: Types.ObjectId) =>
    PresentationProjectModel.find({ presentationId }).select("formIds").lean().exec();

export const findFormsForCountOutdatedForms = (copyIds: string[]) =>
    FormModel.find({ _id: { $in: copyIds }, isDeleted: false })
        .select("originFormId originContentHash createdAt")
        .lean()
        .exec();

export const findFormsForCountOutdatedForms2 = (originIds: string[], ORIGIN_CONTENT_FIELDS: string) =>
    FormModel.find({ _id: { $in: originIds } }).select(ORIGIN_CONTENT_FIELDS).lean().exec();

export const findPresentationsForPresentationsHome = (mine: { isDeleted: boolean; $or: ({ creatorId: Types.ObjectId; "participants.userId"?: undefined; } | { "participants.userId": Types.ObjectId; creatorId?: undefined; })[]; }, ACTIVE_LIMIT: number) =>
    PresentationModel.find({ ...mine, status: { $in: ["in_progress", "draft"] } })
          .sort({ updatedAt: -1 })
          .limit(ACTIVE_LIMIT)
          .lean()
          .exec();

export const findPresentationsForPresentationsHome2 = (mine: { isDeleted: boolean; $or: ({ creatorId: Types.ObjectId; "participants.userId"?: undefined; } | { "participants.userId": Types.ObjectId; creatorId?: undefined; })[]; }, RECENT_LIMIT: number) =>
    PresentationModel.find(mine).sort({ updatedAt: -1 }).limit(RECENT_LIMIT).lean().exec();

export const findPresentationForPresentationsHome = (mine: { isDeleted: boolean; $or: ({ creatorId: Types.ObjectId; "participants.userId"?: undefined; } | { "participants.userId": Types.ObjectId; creatorId?: undefined; })[]; }) =>
    PresentationModel.findOne({ ...mine, status: "finished" }).sort({ finishedAt: -1 }).select("_id name finishedAt").lean().exec();

export const findPresentationProjectForPresentationsHome = (currentProjectId: any) =>
    PresentationProjectModel.findById(currentProjectId).select("name image").lean().exec();
