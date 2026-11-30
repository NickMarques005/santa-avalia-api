// Consultas usadas por presentationEvaluations.service (extraídas do service: só acesso a dados, sem regra).
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { PresentationProjectModel } from "../models/presentationProject.model";
import { Types } from "mongoose";
import type { EvaluationRow } from "../services/presentationEvaluations.service";
import { UserModel } from "@domains/users/models/user.model";

export const findEvaluationsForMaterializePresentationEvaluations = (presentationId: string) =>
    EvaluationModel.find({ presentationId }).select("projectId formId formAssignmentId").lean().exec();

export const findPresentationProjectsForOrderedProjects = (presentationId: string) =>
    PresentationProjectModel.find({ presentationId: new Types.ObjectId(presentationId) })
        .sort({ createdAt: -1, _id: -1 })
        .select("_id formIds formEvaluators")
        .lean()
        .exec();

export const findEvaluationsForPresentationEvaluations = (presentationId: string, canManage: boolean, userId: string, ROW_FIELDS: string) =>
    EvaluationModel.find({
        presentationId,
        discarded: { $ne: true },
        ...(canManage ? {} : { evaluatorId: new Types.ObjectId(userId) }),
      })
        .select(ROW_FIELDS)
        .lean()
        .exec();

export const aggregateEvaluationsForMyPresentationEvaluations = (base: { presentationId: Types.ObjectId; discarded: { $ne: boolean; }; evaluatorId: Types.ObjectId; }) =>
    EvaluationModel.aggregate<{ _id: string; n: number }>([{ $match: base }, { $group: { _id: "$status", n: { $sum: 1 } } }]);

export const countEvaluationsForMyPresentationEvaluations = (match: { presentationId: Types.ObjectId; discarded: { $ne: boolean; }; evaluatorId: Types.ObjectId; } | { status: { $in: string[]; }; presentationId: Types.ObjectId; discarded: { $ne: boolean; }; evaluatorId: Types.ObjectId; }) =>
    EvaluationModel.countDocuments(match);

export const aggregateEvaluationsForMyPresentationEvaluations2 = (match: { presentationId: Types.ObjectId; discarded: { $ne: boolean; }; evaluatorId: Types.ObjectId; } | { status: { $in: string[]; }; presentationId: Types.ObjectId; discarded: { $ne: boolean; }; evaluatorId: Types.ObjectId; }, projectIds: Types.ObjectId[], page: number, limit: number) =>
    EvaluationModel.aggregate<EvaluationRow>([
        { $match: match },
        { $addFields: { _order: { $indexOfArray: [projectIds, "$projectId"] } } },
        { $sort: { _order: 1, formId: 1, _id: 1 } },
        { $skip: (page - 1) * limit },
        { $limit: limit },
      ]);

export const findEvaluationsForPresentationProjectProgress = (presentationOid: Types.ObjectId) =>
    EvaluationModel.find({ presentationId: presentationOid, discarded: { $ne: true } }).select("projectId formId").lean().exec();

export const aggregateEvaluationsForPresentationProjectProgress = (presentationOid: Types.ObjectId) =>
    EvaluationModel.aggregate<{ _id: Types.ObjectId; total: number; submitted: number }>([
          { $match: { presentationId: presentationOid, discarded: { $ne: true } } },
          {
            $group: {
              _id: "$projectId",
              total: { $sum: 1 },
              submitted: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
            },
          },
        ]);

export const findEvaluationsForPresentationProjectProgress2 = (presentationOid: Types.ObjectId, pageProjects: { projectId: string; total: number; submitted: number; openFormIds: string[]; }[], ROW_FIELDS: string) =>
    EvaluationModel.find({
            presentationId: presentationOid,
            discarded: { $ne: true },
            projectId: { $in: pageProjects.map((p) => new Types.ObjectId(p.projectId)) },
          })
            .select(ROW_FIELDS)
            .sort({ formId: 1, _id: 1 })
            .lean()
            .exec();

export const findUsersForToEvaluationItems = (memberIds: string[]) =>
    UserModel.find({ _id: { $in: memberIds } })
        .select("name avatar")
        .lean()
        .exec();
