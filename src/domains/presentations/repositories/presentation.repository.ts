import { FilterQuery, Types } from "mongoose";
import { accentInsensitiveRegex } from "@utils/helpers/search/accentInsensitiveRegex.helper";
import { PresentationModel } from "../models/presentation.model";
import {
  IPresentationParticipant,
  PresentationDocument,
} from "@app-types/models/presentation.model.types";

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
