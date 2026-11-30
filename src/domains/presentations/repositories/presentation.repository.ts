import { FilterQuery, Types } from "mongoose";
import { accentInsensitiveRegex } from "@utils/helpers/search/accentInsensitiveRegex.helper";
import { PresentationModel } from "../models/presentation.model";
import {
  IPresentationParticipant,
  PresentationDocument,
} from "@domains/presentations/models/presentation.model.types";
import { FormModel } from "@domains/forms/models/form.model";
import type { FlattenMaps } from "mongoose";
import { PresentationProjectModel } from "../models/presentationProject.model";
import type { FormDocument } from "../../forms/models/form.model.types";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";

export const createPresentation = async (data: Partial<PresentationDocument>) => {
  return PresentationModel.create(data);
};

export const findPresentationById = async (id: string | Types.ObjectId) => {
  return PresentationModel.findById(id).lean().exec();
};

export const findPresentationByIdWithParticipants = async (id: string | Types.ObjectId) => {
  return PresentationModel.findById(id)
    .populate("participants.userId", "name email avatar role uid")
    .lean()
    .exec();
};

export const findPresentationsPaged = async (opts: {
  userId?: string;
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
}) => {
  const { userId, status, search, page = 1, limit = 10 } = opts;
  const skip = (page - 1) * limit;

  const query: FilterQuery<PresentationDocument> = { isDeleted: false };

  if (userId) {
    const uid = new Types.ObjectId(userId);
    query.$or = [{ creatorId: uid }, { "participants.userId": uid }];
  }
  if (status) query.status = status;
  const nameRegex = accentInsensitiveRegex(search);
  if (nameRegex) query.name = nameRegex;

  const [items, total] = await Promise.all([
    PresentationModel.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean().exec(),
    PresentationModel.countDocuments(query).exec(),
  ]);

  return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
};

export const updatePresentationById = async (
  id: string,
  update: Partial<PresentationDocument>,
) => {
  return PresentationModel.findByIdAndUpdate(id, { $set: update }, { new: true })
    .lean()
    .exec();
};

export const softDeletePresentationById = async (id: string) => {
  return PresentationModel.findByIdAndUpdate(
    id,
    { $set: { isDeleted: true, deletedAt: new Date() } },
    { new: true },
  )
    .lean()
    .exec();
};

export const addParticipantsToPresentation = async (
  id: string,
  participants: IPresentationParticipant[],
) => {
  return PresentationModel.findByIdAndUpdate(
    id,
    { $push: { participants: { $each: participants } } },
    { new: true },
  )
    .lean()
    .exec();
};

export const removeParticipantFromPresentation = async (
  id: string,
  userId: string | Types.ObjectId,
) => {
  return PresentationModel.findByIdAndUpdate(
    id,
    { $pull: { participants: { userId: new Types.ObjectId(userId) } } },
    { new: true },
  )
    .lean()
    .exec();
};

export const addProjectToPresentation = async (
  id: string,
  projectId: string | Types.ObjectId,
) => {
  return PresentationModel.findByIdAndUpdate(
    id,
    { $addToSet: { projectIds: new Types.ObjectId(projectId) } },
    { new: true },
  )
    .lean()
    .exec();
};

export const removeProjectFromPresentation = async (
  id: string,
  projectId: string | Types.ObjectId,
) => {
  return PresentationModel.findByIdAndUpdate(
    id,
    { $pull: { projectIds: new Types.ObjectId(projectId) } },
    { new: true },
  )
    .lean()
    .exec();
};

/** Troca de status condicionada ao status atual — dois cliques em "Iniciar" nunca materializam duas vezes. */
export const transitionPresentationStatus = async (
  id: string,
  from: PresentationDocument["status"],
  update: Partial<PresentationDocument>,
) => {
  return PresentationModel.findOneAndUpdate({ _id: id, status: from, isDeleted: false }, { $set: update }, { new: true })
    .lean()
    .exec();
};

export const PresentationRepository = {
  transitionStatus: transitionPresentationStatus,
  create: createPresentation,
  findById: findPresentationById,
  findByIdWithParticipants: findPresentationByIdWithParticipants,
  findPaged: findPresentationsPaged,
  updateById: updatePresentationById,
  softDelete: softDeletePresentationById,
  addParticipants: addParticipantsToPresentation,
  removeParticipant: removeParticipantFromPresentation,
  addProject: addProjectToPresentation,
  removeProject: removeProjectFromPresentation,
};

export const findFormForPresentationFormUsage = (formId: string) =>
    FormModel.findOne({ _id: formId, type: "single" })
        .select("title description header sections scoring settings.evaluation status isDeleted updatedAt type ownerId eventId")
        .lean()
        .exec();

export const findFormsForPresentationFormUsage = (sourceId: Types.ObjectId) =>
    FormModel.find({ originFormId: sourceId, type: "presentation", isDeleted: { $ne: true } })
        .select("_id originContentHash createdAt")
        .lean()
        .exec();

export const findPresentationProjectsForPresentationFormUsage = (copies: (FlattenMaps<FormDocument> & Required<{ _id: Types.ObjectId; }> & { __v: number; })[]) =>
    PresentationProjectModel.find({ formIds: { $in: copies.map((c) => c._id) } })
        .select("presentationId formIds")
        .lean()
        .exec();

export const findPresentationsForPresentationFormUsage = (usageByPresentation: Map<string, { copyId: string; projectCount: number; }>, userId: Types.ObjectId) =>
    PresentationModel.find({ _id: { $in: [...usageByPresentation.keys()] }, "participants.userId": userId })
        .select("name status settings.grading creatorId participants")
        .sort({ updatedAt: -1 })
        .lean()
        .exec();

export const findEvaluationsForCancelPresentation = (presentationId: string) =>
    EvaluationModel.find({ presentationId, "attachments.0": { $exists: true } }).select("_id").lean().exec();

export const updatePresentationProjectsForCancelPresentation = (presentationId: string) =>
    PresentationProjectModel.updateMany({ presentationId }, { $set: { timer: null } }).exec();

export const updatePresentationForPresentationTurn = (presentationId: string, currentProjectId: Types.ObjectId | null | undefined, update: Record<string, unknown>) =>
    PresentationModel.findOneAndUpdate(
        { _id: presentationId, status: "in_progress", currentProjectId: currentProjectId ?? null },
        update,
        { new: true },
      )
        .lean()
        .exec();

export const updatePresentationProjectsForRemoveParticipant = (presentationOid: Types.ObjectId, targetUserId: string) =>
    PresentationProjectModel.updateMany(
        { presentationId: presentationOid },
        { $pull: { "formEvaluators.$[].evaluatorIds": new Types.ObjectId(targetUserId) } },
      ).exec();

export const updatePresentationProjectsForRemoveParticipant2 = (presentationOid: Types.ObjectId) =>
    PresentationProjectModel.updateMany(
        { presentationId: presentationOid },
        { $pull: { formEvaluators: { evaluatorIds: { $size: 0 } } } },
      ).exec();
