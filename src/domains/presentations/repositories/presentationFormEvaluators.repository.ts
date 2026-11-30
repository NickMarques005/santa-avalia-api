// Consultas usadas por presentationFormEvaluators.service (extraídas do service: só acesso a dados, sem regra).
import { PresentationProjectModel } from "../models/presentationProject.model";
import { Types } from "mongoose";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";

export const findPresentationProjectForPair = (projectId: string, presentationId: string) =>
    PresentationProjectModel.findOne({
        _id: new Types.ObjectId(projectId),
        presentationId: new Types.ObjectId(presentationId),
      })
        .select("formIds formEvaluators")
        .lean()
        .exec();

export const findEvaluationsForSetPresentationFormEvaluators = (pairFilter: { presentationId: Types.ObjectId; projectId: Types.ObjectId; formId: Types.ObjectId; discarded: { $ne: boolean; }; }) =>
    EvaluationModel.find({ ...pairFilter, evaluatorId: { $ne: null } })
          .select("evaluatorId status answers submittedAt")
          .lean()
          .exec();

export const updatePresentationProjectForSetPresentationFormEvaluators = (projectOid: Types.ObjectId, formOid: Types.ObjectId) =>
    PresentationProjectModel.updateOne({ _id: projectOid }, { $pull: { formEvaluators: { formId: formOid } } }).exec();

export const updatePresentationProjectForSetPresentationFormEvaluators2 = (projectOid: Types.ObjectId, formOid: Types.ObjectId, ids: string[]) =>
    PresentationProjectModel.updateOne(
          { _id: projectOid },
          { $push: { formEvaluators: { formId: formOid, evaluatorIds: ids.map((id) => new Types.ObjectId(id)), claimed: false } } },
        ).exec();

export const existsEvaluationForClaimPresentationForm = (pairFilter: { presentationId: Types.ObjectId; projectId: Types.ObjectId; formId: Types.ObjectId; discarded: { $ne: boolean; }; }) =>
    EvaluationModel.exists(pairFilter);

export const updatePresentationProjectForClaimPresentationForm = (projectId: string, formOid: Types.ObjectId, userId: string) =>
    PresentationProjectModel.updateOne(
        { _id: new Types.ObjectId(projectId), "formEvaluators.formId": { $ne: formOid } },
        { $push: { formEvaluators: { formId: formOid, evaluatorIds: [new Types.ObjectId(userId)], claimed: true } } },
      ).exec();

export const findEvaluationForClaimPresentationForm = (pairFilter: { presentationId: Types.ObjectId; projectId: Types.ObjectId; formId: Types.ObjectId; discarded: { $ne: boolean; }; }, userId: string) =>
    EvaluationModel.findOne({ ...pairFilter, evaluatorId: new Types.ObjectId(userId) })
        .select("_id")
        .lean()
        .exec();

export const findEvaluationForReleasePresentationClaim = (evaluationId: string, presentationId: string) =>
    EvaluationModel.findOne({
        _id: new Types.ObjectId(evaluationId),
        presentationId: new Types.ObjectId(presentationId),
        discarded: { $ne: true },
      })
        .select("projectId formId evaluatorId status")
        .lean()
        .exec();

export const updatePresentationProjectForReleasePresentationClaim = (projectId: string, formId: string) =>
    PresentationProjectModel.updateOne(
        { _id: new Types.ObjectId(projectId) },
        { $pull: { formEvaluators: { formId: new Types.ObjectId(formId) } } },
      ).exec();

export const findPresentationProjectsForOpenPresentationForms = (presentationOid: Types.ObjectId) =>
    PresentationProjectModel.find({ presentationId: presentationOid })
          .sort({ createdAt: -1, _id: -1 })
          .select("formIds formEvaluators")
          .lean()
          .exec();

export const findEvaluationsForOpenPresentationForms = (presentationOid: Types.ObjectId) =>
    EvaluationModel.find({ presentationId: presentationOid, discarded: { $ne: true } }).select("projectId formId").lean().exec();
