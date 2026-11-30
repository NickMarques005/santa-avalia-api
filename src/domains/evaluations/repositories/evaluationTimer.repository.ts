// Consultas usadas por evaluationTimer.service (extraídas do service: só acesso a dados, sem regra).
import { EvaluationModel } from "../models/evaluation.model";
import type { FilterQuery, Types } from "mongoose";
import type { EvaluationDocument } from "@domains/evaluations/models/evaluation.model.types";

export const updateEvaluationForApplyEvaluationTimerAction = (filter: FilterQuery<EvaluationDocument>, stamp: { updatedById: Types.ObjectId; updatedByName: string | null; updatedAt: string; }) =>
    EvaluationModel.updateOne({ ...filter, $or: [{ timer: null }, { "timer.runningSince": null }] }, [
          { $set: { timer: { runningSince: "$$NOW", accumulatedMs: { $ifNull: ["$timer.accumulatedMs", 0] }, ...stamp } } },
        ]).exec();

export const updateEvaluationForApplyEvaluationTimerAction2 = (filter: FilterQuery<EvaluationDocument>, stopUpdateValue: { $set: { timer: { runningSince: null; accumulatedMs: { $add: ({ $ifNull: (string | number)[]; $subtract?: undefined; } | { $subtract: string[]; $ifNull?: undefined; })[]; }; }; }; }[]) =>
    EvaluationModel.updateOne({ ...filter, "timer.runningSince": { $ne: null } }, stopUpdateValue).exec();

export const updateEvaluationForApplyEvaluationTimerAction3 = (filter: FilterQuery<EvaluationDocument>, stamp: { updatedById: Types.ObjectId; updatedByName: string | null; updatedAt: string; }) =>
    EvaluationModel.updateOne(filter, [{ $set: { timer: { runningSince: null, accumulatedMs: 0, ...stamp } } }]).exec();

export const findEvaluationForApplyEvaluationTimerAction = (filter: FilterQuery<EvaluationDocument>) =>
    EvaluationModel.findOne(filter).select("timer").lean().exec();

export const findEvaluationsForStopRunningEvaluationTimers = (filter: FilterQuery<EvaluationDocument>) =>
    EvaluationModel.find({ ...filter, "timer.runningSince": { $ne: null } }).select("_id").lean().exec();

export const findEvaluationsForStopRunningEvaluationTimers2 = (ids: Types.ObjectId[]) =>
    EvaluationModel.find({ _id: { $in: ids } }).select("projectId evaluatorId timer").lean().exec();
