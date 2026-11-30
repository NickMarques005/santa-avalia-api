// Consultas usadas por presentationTimer.service (extraídas do service: só acesso a dados, sem regra).
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import type { Types } from "mongoose";
import { UserModel } from "@domains/users/models/user.model";

export const findEvaluationForControlPresentationEvaluationTimer = (filter: { _id: Types.ObjectId; presentationId: Types.ObjectId; discarded: { $ne: boolean; }; }) =>
    EvaluationModel.findOne(filter).select("projectId evaluatorId status").lean().exec();

export const findUserForControlPresentationEvaluationTimer = (userId: string) =>
    UserModel.findById(userId).select("name").lean().exec();
