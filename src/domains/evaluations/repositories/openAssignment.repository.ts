// Consultas usadas por openAssignment.service (extraídas do service: só acesso a dados, sem regra).
import { EvaluationModel } from "../models/evaluation.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import type { Types, FlattenMaps } from "mongoose";
import { FormModel } from "@domains/forms/models/form.model";
import type { FormAssignmentDocument } from "../../formAssignments/models/formAssignment.model.types";
import { EVALUATION_PENDING_STATUSES } from "@domains/evaluations/models/evaluation.model.types";

export const findEvaluationForClaimEvaluation = (formAssignmentId: string, memberId: string) =>
    EvaluationModel.findOne({ formAssignmentId, evaluatorId: memberId }).lean();

export const findProjectForClaimEvaluation = (projectId: Types.ObjectId, eventId: string) =>
    ProjectModel.findOne({ _id: projectId, eventId, isDeleted: false }).select("name isPublished groupMembers").lean();

export const findFormForClaimEvaluation = (formId: Types.ObjectId) =>
    FormModel.findOne({ _id: formId, isDeleted: false }).select("status").lean();

export const findProjectsForOpenAssignments = (assignments: (FlattenMaps<FormAssignmentDocument> & Required<{ _id: Types.ObjectId; }> & { __v: number; })[]) =>
    ProjectModel.find({ _id: { $in: [...new Set(assignments.map((a) => String(a.projectId)))] }, isPublished: true, isDeleted: false })
                .select("name image.url")
                .lean();

export const findFormsForOpenAssignments = (assignments: (FlattenMaps<FormAssignmentDocument> & Required<{ _id: Types.ObjectId; }> & { __v: number; })[]) =>
    FormModel.find({ _id: { $in: [...new Set(assignments.map((a) => String(a.formId)))] }, status: "published", isDeleted: false })
                .select("title")
                .lean();

export const findEvaluationsForOpenAssignments = (assignmentIds: string[], memberId: string) =>
    EvaluationModel.find({ formAssignmentId: { $in: assignmentIds }, evaluatorId: memberId })
                .select("formAssignmentId status lockedAt lockReason startedLate discarded timer")
                .lean();

export const findEvaluationsForOpenAssignments2 = (assignmentIds: string[], memberId: string) =>
    EvaluationModel.find({
                formAssignmentId: { $in: assignmentIds },
                evaluatorId: { $ne: memberId },
                status: "completed",
                discarded: { $ne: true },
            })
                .select("formAssignmentId evaluatorId")
                .sort({ submittedAt: -1 })
                .lean();

export const findEvaluationForReleaseClaim = (formAssignmentId: string, memberId: string) =>
    EvaluationModel.findOne({ formAssignmentId, evaluatorId: memberId, invite: null })
            .select("status")
            .lean();

export const deleteEvaluationForReleaseClaim = (evaluationId: Types.ObjectId) =>
    EvaluationModel.deleteOne({ _id: evaluationId, status: { $in: EVALUATION_PENDING_STATUSES } });

export const findProjectForSetOpenAssignmentsClosed = (projectId: Types.ObjectId) =>
    ProjectModel.findById(projectId).select("name").lean();

export const findFormForSetOpenAssignmentsClosed = (formId: Types.ObjectId) =>
    FormModel.findById(formId).select("title").lean();
