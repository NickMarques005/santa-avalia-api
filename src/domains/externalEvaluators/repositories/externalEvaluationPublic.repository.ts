// Consultas usadas por externalEvaluationPublic.service (extraídas do service: só acesso a dados, sem regra).
import { ExternalEvaluatorInviteModel } from "../models/externalEvaluatorInvite.model";
import { hashOpaqueToken } from "@utils/helpers/token/opaqueToken.helper";
import { UserModel } from "@domains/users/models/user.model";
import { AcademicEventModel } from "@domains/events/models/event.model";
import type { Types } from "mongoose";
import { PresentationModel } from "@domains/presentations/models/presentation.model";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import type { InviteTargetPair } from "../services/externalInvite.service";
import { FormAssignmentModel } from "@domains/formAssignments/models/formAssignment.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import { PresentationProjectModel } from "@domains/presentations/models/presentationProject.model";
import { FormModel } from "@domains/forms/models/form.model";

export const findExternalEvaluatorInviteForActiveInvite = (token: string) =>
    ExternalEvaluatorInviteModel.findOne({ tokenHash: hashOpaqueToken(token) }).exec();

export const findUserForIdentity = (email: string) =>
    UserModel.findOne({ email: email })
            .collation({ locale: "en", strength: 2 })
            .select("_id uid name")
            .lean()
            .exec();

export const findEventForPublicContext = (eventId: Types.ObjectId | null | undefined) =>
    AcademicEventModel.findById(eventId).select("name status isArchived isDeleted shortDescription image effectiveEndAt extendedEndAt").lean().exec();

export const findPresentationForPublicContext = (presentationId: Types.ObjectId | null | undefined) =>
    PresentationModel.findById(presentationId).select("name status isDeleted description image period settings.evaluation currentProjectId presentedProjectIds").lean().exec();

export const findEvaluationForFindExternalEvaluation = (pairFilter: { projectId: Types.ObjectId; formId: Types.ObjectId; eventId: Types.ObjectId; presentationId?: undefined; } | { projectId: Types.ObjectId; formId: Types.ObjectId; presentationId: Types.ObjectId; eventId?: undefined; }, userId: Types.ObjectId) =>
    EvaluationModel.findOne({ ...pairFilter, evaluatorId: userId }).exec();

export const findEvaluationForFindExternalEvaluation2 = (pairFilter: { projectId: Types.ObjectId; formId: Types.ObjectId; eventId: Types.ObjectId; presentationId?: undefined; } | { projectId: Types.ObjectId; formId: Types.ObjectId; presentationId: Types.ObjectId; eventId?: undefined; }, inviteInviteId: Types.ObjectId) =>
    EvaluationModel.findOne({ ...pairFilter, "external.inviteId": inviteInviteId }).exec();

export const findFormAssignmentForEnsureExternalEvaluation = (ctxId: string, projectId: string, formId: string) =>
    FormAssignmentModel.findOne({ eventId: ctxId, projectId: projectId, formId: formId })
                .select("_id")
                .lean()
                .exec();

export const findEvaluationForEnsureExternalEvaluation = (ctxId: string, projectId: string, formId: string) =>
    EvaluationModel.findOne({ presentationId: ctxId, projectId: projectId, formId: formId })
                .select("formAssignmentId")
                .lean()
                .exec();

export const findProjectsForFindProjectCards = (filter: { _id: { $in: string[]; }; }, fields: string) =>
    ProjectModel.find(filter).select(fields).lean().exec();

export const findPresentationProjectsForFindProjectCards = (filter: { _id: { $in: string[]; }; }, fields: string) =>
    PresentationProjectModel.find(filter).select(fields).lean().exec();

export const updateExternalEvaluatorInviteForExternalInviteOverview = (inviteId: Types.ObjectId) =>
    ExternalEvaluatorInviteModel.updateOne({ _id: inviteId }, { $inc: { accessCount: 1 }, $set: { lastAccessAt: new Date() } });

export const findEvaluationsForExternalInviteOverview = (contextFilter: { eventId: Types.ObjectId; presentationId?: undefined; } | { presentationId: Types.ObjectId; eventId?: undefined; }, ownFilter: { $or: ({ "external.inviteId": Types.ObjectId; evaluatorId?: undefined; } | { evaluatorId: Types.ObjectId; "external.inviteId"?: undefined; })[]; "external.inviteId"?: undefined; } | { "external.inviteId": Types.ObjectId; $or?: undefined; }) =>
    EvaluationModel.find({ ...contextFilter, ...ownFilter })
                .select("projectId formId status submittedAt evaluatorId invite")
                .lean()
                .exec();

export const findFormsForExternalInviteOverview = (targets: InviteTargetPair[]) =>
    FormModel.find({ _id: { $in: [...new Set(targets.map((t) => t.formId))] } }).select("title").lean().exec();

export const findFormForExternalTarget = (formId: string) =>
    FormModel.findById(formId).lean().exec();

export const findFormForExternalFormVideoUrl = (formId: string) =>
    FormModel.findById(formId).select("sections").lean().exec();
