// Consultas usadas por generateReport.service (extraídas do service: só acesso a dados, sem regra).
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { FormModel } from "@domains/forms/models/form.model";
import type { Types } from "mongoose";
import { DisciplineModel } from "@domains/disciplines/models/discipline.model";
import { UserModel } from "@domains/users/models/user.model";

export const findEvaluationForOriginId = (evaluationId: string, evaluationOriginKey: string) =>
    EvaluationModel.findById(evaluationId).select(evaluationOriginKey).lean().exec();

export const findEvaluationForSubjectName = (evaluationId: string) =>
    EvaluationModel.findById(evaluationId).select("formId projectId").lean().exec();

export const findFormForSubjectName = (formId: Types.ObjectId) =>
    FormModel.findById(formId).select("title").lean().exec();

export const findDisciplineForSubjectName = (disciplineId: string) =>
    DisciplineModel.findById(disciplineId).select("name").lean().exec();

export const findUserForGenerateReport = (requesterUid: string) =>
    UserModel.findOne({ uid: requesterUid }).select("role").lean().exec();
