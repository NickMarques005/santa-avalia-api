// Consultas usadas por adminStorage.service (extraídas do service: só acesso a dados, sem regra).
import { AcademicEventModel } from "@domains/events/models/event.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { UserModel } from "@domains/users/models/user.model";
import type { EvaluationDocument } from "../../evaluations/models/evaluation.model.types";
import { AssetModel } from "@domains/assets/models/asset.model";
import { FormModel } from "@domains/forms/models/form.model";
import type mongoose from "mongoose";
import { ReportModel } from "@domains/reports/models/report.model";

export const findEventsForEventLabels = (validIds: string[]) =>
    AcademicEventModel.find({ _id: { $in: validIds } }).select("name").lean().exec();

export const findProjectsForProjectLabels = (validIds: string[]) =>
    ProjectModel.find({ _id: { $in: validIds } }).select("name").lean().exec();

export const findEvaluationsForEvaluationLabels = (validIds: string[]) =>
    EvaluationModel.find({ _id: { $in: validIds } }).select("projectId evaluatorId external.name").lean().exec();

export const findUsersForEvaluationLabels = (evaluations: (mongoose.FlattenMaps<EvaluationDocument> & Required<{ _id: mongoose.Types.ObjectId; }> & { __v: number; })[]) =>
    UserModel.find({ _id: { $in: evaluations.flatMap((evaluation) => (evaluation.evaluatorId ? [evaluation.evaluatorId] : [])) } }).select("name").lean().exec();

export const findEvaluationForFileLabels = (evaluationId: string) =>
    EvaluationModel.findById(evaluationId).select("attachments.id attachments.name").lean().exec();

export const findAssetsForCollectReferencedKeys = () =>
    AssetModel.find({ reference_count: { $gt: 0 } }).select("public_id").lean().exec();

export const findFormsForUsages = (validIds: string[]) =>
    FormModel.find({ _id: { $in: validIds } }).select("title").lean().exec();

export const existsAssetForUsages = (key: string) =>
    AssetModel.exists({ public_id: key, reference_count: { $gt: 0 } });

export const findReportTitlesByStorageKeys = (storageKeys: string[]) =>
    ReportModel.find({ storageKey: { $in: storageKeys } }).select("title storageKey").lean().exec();
