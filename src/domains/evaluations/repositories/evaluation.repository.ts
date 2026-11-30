// Consultas usadas por evaluation.service (extraídas do service: só acesso a dados, sem regra).
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import type { FlattenMaps, Types } from "mongoose";
import type { EvaluationDocument } from "../models/evaluation.model.types";

export const deleteEvaluationsForCancelPresentation = (presentationId: string) =>
    EvaluationModel.deleteMany({ presentationId }).exec();

export const deleteEvaluationsForSetPresentationFormEvaluators = (removed: (FlattenMaps<EvaluationDocument> & Required<{ _id: Types.ObjectId; }> & { __v: number; })[]) =>
    EvaluationModel.deleteMany({ _id: { $in: removed.map((row) => row._id) } }).exec();

export const deleteEvaluationForReleasePresentationClaim = (evaluationId: Types.ObjectId) =>
    EvaluationModel.deleteOne({ _id: evaluationId }).exec();
