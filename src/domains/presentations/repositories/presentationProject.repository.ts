import { FilterQuery, Types } from "mongoose";
import { PresentationProjectModel } from "../models/presentationProject.model";
import { PresentationProjectDocument } from "@domains/presentations/models/presentation.model.types";
import { FormModel } from "@domains/forms/models/form.model";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { EVALUATOR_IDENTITY_FIELDS } from "@domains/evaluations/utils/evaluatorIdentity.helper";
import { UserModel } from "@domains/users/models/user.model";
import { DisciplineModel } from "@domains/disciplines/models/discipline.model";
import { PresentationModel } from "../models/presentation.model";
import type { FlattenMaps } from "mongoose";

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

/** Projeto de apresentação que usa este form (o form de apresentação pertence a um só). */
export const findPresentationLinkByForm = (formId: string) =>
  PresentationProjectModel.findOne({ formIds: formId }).select("presentationId").lean().exec();

export const findFormsForCopiesState = (copyIds: string[]) =>
    FormModel.find({ _id: { $in: copyIds }, isDeleted: false })
            .select("title description theme formSnapshot sections originFormId originContentHash createdAt")
            .lean()
            .exec();

export const findFormsForCopiesState2 = (originIds: string[], ORIGIN_CONTENT_FIELDS: string) =>
    FormModel.find({ _id: { $in: originIds } }).select(`${ORIGIN_CONTENT_FIELDS} ownerId type eventId`).lean().exec();

export const findEvaluationsForFormEvaluationsByPair = (presentationId: string) =>
    EvaluationModel.find({ presentationId, discarded: { $ne: true } })
        .select(`projectId formId status ${EVALUATOR_IDENTITY_FIELDS}`)
        .lean()
        .exec();

export const findUsersForFormEvaluationsByPair = (memberIds: string[]) =>
    UserModel.find({ _id: { $in: memberIds } }).select("name avatar").lean().exec();

export const countDisciplinesForPresentationDisciplineIds = (unique: string[], presentationId: string) =>
    DisciplineModel.countDocuments({ _id: { $in: unique }, presentationId, isDeleted: false }).exec();

export const findPresentationProjectsForImportPresentationProjects = (presentationId: string) =>
    PresentationProjectModel.find({ presentationId }).select("name").lean();

export const findFormForCreatePresentationCopy = (sourceId: string, ORIGIN_CONTENT_FIELDS: string) =>
    FormModel.findById(sourceId).select(ORIGIN_CONTENT_FIELDS).lean().exec();

export const findFormForFindExistingCopyId = (ids: unknown[], sourceId: unknown) =>
    FormModel.findOne({ _id: { $in: ids }, originFormId: sourceId, isDeleted: false })
        .select("_id")
        .lean()
        .exec();

export const updatePresentationForCreateLinkedCopy = (presentationId: string) =>
    PresentationModel.updateOne({ _id: presentationId }, { $set: { "settings.grading.formWeights": null } }).exec();

export const updatePresentationProjectsForLinkFormToPresentationProjects = (pending: (FlattenMaps<PresentationProjectDocument> & Required<{ _id: Types.ObjectId; }> & { __v: number; })[], copyId: string) =>
    PresentationProjectModel.updateMany(
        { _id: { $in: pending.map((p) => p._id) } },
        { $addToSet: { formIds: new Types.ObjectId(copyId) } },
      ).exec();

export const updatePresentationProjectsForSyncPresentationForms = (presentationOid: Types.ObjectId, fromOid: Types.ObjectId, toOid: Types.ObjectId) =>
    PresentationProjectModel.updateMany(
          { presentationId: presentationOid, formIds: fromOid },
          { $set: { "formIds.$": toOid } },
        ).exec();

export const updatePresentationProjectsForSyncPresentationForms2 = (presentationOid: Types.ObjectId, fromOid: Types.ObjectId, toOid: Types.ObjectId) =>
    PresentationProjectModel.updateMany(
          { presentationId: presentationOid, "formEvaluators.formId": fromOid },
          { $set: { "formEvaluators.$[e].formId": toOid } },
          { arrayFilters: [{ "e.formId": fromOid }] },
        ).exec();

export const updatePresentationForSyncPresentationForms = (presentationOid: Types.ObjectId, fromOid: Types.ObjectId, toOid: Types.ObjectId) =>
    PresentationModel.updateOne(
          { _id: presentationOid, "settings.grading.formWeights.formId": fromOid },
          { $set: { "settings.grading.formWeights.$[w].formId": toOid } },
          { arrayFilters: [{ "w.formId": fromOid }] },
        ).exec();
