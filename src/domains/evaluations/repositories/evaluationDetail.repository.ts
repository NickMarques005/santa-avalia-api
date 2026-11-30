// Consultas usadas por evaluationDetail.service (extraídas do service: só acesso a dados, sem regra).
import { FormModel } from "@domains/forms/models/form.model";
import type { Types, FlattenMaps } from "mongoose";
import { PresentationProjectModel } from "@domains/presentations/models/presentationProject.model";
import { EvaluationModel } from "../models/evaluation.model";
import { UserModel } from "@domains/users/models/user.model";
import type { EvaluationDocument } from "../models/evaluation.model.types";
import { ProjectModel } from "@domains/projects/models/project.model";

export const findFormForPresentationEvaluationDetail = (formId: Types.ObjectId) =>
    FormModel.findById(formId).lean();

export const findPresentationProjectForPresentationEvaluationDetail = (projectId: Types.ObjectId) =>
    PresentationProjectModel.findById(projectId).select("name description image.url groupMembers").lean();

export const findEvaluationsForPresentationEvaluationDetail = (formAssignmentId: Types.ObjectId) =>
    EvaluationModel.find({ formAssignmentId: formAssignmentId }).select("evaluatorId status discarded").lean();

export const findUsersForPresentationEvaluationDetail = (pairEvaluations: (FlattenMaps<EvaluationDocument> & Required<{ _id: Types.ObjectId; }> & { __v: number; })[]) =>
    UserModel.find({ _id: { $in: pairEvaluations.map((row) => row.evaluatorId) } })
            .select("name avatar role")
            .lean();

export const findProjectForEvaluationDetail = (projectId: Types.ObjectId, PROJECT_FIELDS: string) =>
    ProjectModel.findById(projectId).select(PROJECT_FIELDS).lean();
