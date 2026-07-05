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

export const PresentationProjectRepository = {
  create: createPresentationProject,
  findById: findPresentationProjectById,
  findPaged: findPresentationProjectsPaged,
  updateById: updatePresentationProjectById,
  delete: deletePresentationProjectById,
};
