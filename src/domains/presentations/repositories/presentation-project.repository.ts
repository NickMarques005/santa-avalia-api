import { FilterQuery, Types } from "mongoose";
import { PresentationProjectModel } from "../models/presentation-project.model";
import { PresentationProjectDocument } from "@app-types/models/presentation.model.types";

export const createPresentationProject = async (
  data: Partial<PresentationProjectDocument>,
) => {
  return PresentationProjectModel.create(data);
};

export const findPresentationProjectById = async (id: string | Types.ObjectId) => {
  return PresentationProjectModel.findById(id).lean().exec();
};

export const findPresentationProjectsPaged = async (opts: {
  presentationId: string;
  page?: number;
  limit?: number;
}) => {
  const { presentationId, page = 1, limit = 20 } = opts;
  const skip = (page - 1) * limit;

  const query: FilterQuery<PresentationProjectDocument> = {
    presentationId: new Types.ObjectId(presentationId),
  };

  const [items, total] = await Promise.all([
    PresentationProjectModel.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec(),
    PresentationProjectModel.countDocuments(query).exec(),
  ]);

  return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
};

export const updatePresentationProjectById = async (
  id: string,
  update: Partial<PresentationProjectDocument>,
) => {
  return PresentationProjectModel.findByIdAndUpdate(
    id,
    { $set: update },
    { new: true },
  )
    .lean()
    .exec();
};

export const deletePresentationProjectById = async (id: string) => {
  return PresentationProjectModel.findByIdAndDelete(id).lean().exec();
};

export const findAllProjectsByPresentation = async (presentationId: string) => {
  return PresentationProjectModel.find({ presentationId: new Types.ObjectId(presentationId) })
    .select("name formIds formEvaluators createdAt")
    .lean()
    .exec();
};

export const addProjectFormId = async (projectId: string, formId: string | Types.ObjectId) => {
  return PresentationProjectModel.findByIdAndUpdate(
    projectId,
    { $addToSet: { formIds: new Types.ObjectId(String(formId)) } },
    { new: true },
  )
    .lean()
    .exec();
};

export const pullProjectFormId = async (projectId: string, formId: string) => {
  return PresentationProjectModel.findByIdAndUpdate(
    projectId,
    { $pull: { formIds: new Types.ObjectId(formId), formEvaluators: { formId: new Types.ObjectId(formId) } } },
    { new: true },
  )
    .lean()
    .exec();
};

export const PresentationProjectRepository = {
  create: createPresentationProject,
  findById: findPresentationProjectById,
  findAllByPresentation: findAllProjectsByPresentation,
  addFormId: addProjectFormId,
  pullFormId: pullProjectFormId,
  findPaged: findPresentationProjectsPaged,
  updateById: updatePresentationProjectById,
  delete: deletePresentationProjectById,
};
