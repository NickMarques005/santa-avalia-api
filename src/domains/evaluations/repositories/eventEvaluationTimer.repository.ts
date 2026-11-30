// Consultas usadas por eventEvaluationTimer.service (extraídas do service: só acesso a dados, sem regra).
import { EvaluationModel } from "../models/evaluation.model";
import { Types } from "mongoose";
import { UserModel } from "@domains/users/models/user.model";

export const findEvaluationForControlEventEvaluationTimer = (filter: { _id: Types.ObjectId; eventId: Types.ObjectId; discarded: { $ne: boolean; }; }) =>
    EvaluationModel.findOne(filter).select("evaluatorId status lockedAt").lean().exec();

export const findUserForControlEventEvaluationTimer = (uid: string) =>
    UserModel.findOne({ uid }).select("_id name").lean().exec();

export const findEvaluationsForEmitTimerChange = (evaluationIds: string[]) =>
    EvaluationModel.find({ _id: { $in: evaluationIds.map((id) => new Types.ObjectId(id)) } }).lean().exec();
