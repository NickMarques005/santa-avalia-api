// Consultas usadas por externalInvite.service (extraídas do service: só acesso a dados, sem regra).
import { FormAssignmentModel } from "@domains/formAssignments/models/formAssignment.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import type { FlattenMaps, Types } from "mongoose";
import type { FormAssignmentDocument } from "../../formAssignments/models/formAssignment.model.types";
import { FormModel } from "@domains/forms/models/form.model";
import { UserModel } from "@domains/users/models/user.model";
import { ExternalEvaluatorInviteModel } from "../models/externalEvaluatorInvite.model";
import type { InviteTargetPair, InviteRow } from "../services/externalInvite.service";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";

export const findFormAssignmentsForEventInvitePairs = (eventId: string) =>
    FormAssignmentModel.find({ eventId }).select("projectId formId").lean().exec();

export const findProjectsForEventInvitePairs = (assignments: (FlattenMaps<FormAssignmentDocument> & Required<{ _id: Types.ObjectId; }> & { __v: number; })[]) =>
    ProjectModel.find({
            _id: { $in: assignments.map((row) => row.projectId) },
            isPublished: true,
            isDeleted: { $ne: true },
        })
            .select("name groupMembers")
            .lean()
            .exec();

export const findFormsForFindFormsWithUpload = (formIds: string[]) =>
    FormModel.find({ _id: { $in: formIds } }).select("name sections").lean().exec();

export const findUserForSendInviteEmail = (uid: string) =>
    UserModel.findOne({ uid: uid }).select("name").lean().exec();

export const countExternalEvaluatorInvitesForCreateExternalInvite = (scope: { eventId: Types.ObjectId; presentationId?: undefined; } | { presentationId: Types.ObjectId; eventId?: undefined; }, activeInviteFilter: { status: string; $or: ({ expiresAt: null; } | { expiresAt: { $gt: Date; }; })[]; }) =>
    ExternalEvaluatorInviteModel.countDocuments({ ...scope, ...activeInviteFilter });

export const existsExternalEvaluatorInviteForCreateExternalInvite = (scope: { eventId: Types.ObjectId; presentationId?: undefined; } | { presentationId: Types.ObjectId; eventId?: undefined; }, email: string, activeInviteFilter: { status: string; $or: ({ expiresAt: null; } | { expiresAt: { $gt: Date; }; })[]; }) =>
    ExternalEvaluatorInviteModel.exists({ ...scope, email: email, ...activeInviteFilter });

export const existsUserForCreateExternalInvite = (email: string) =>
    UserModel.exists({ email: email });

export const createExternalEvaluatorInviteForCreateExternalInvite = (contextType: string, contextId: Types.ObjectId, name: string, email: string, tokenHash: string, expiresAt: Date | null | undefined, length: number, allowed: InviteTargetPair[], inviterId: Types.ObjectId) =>
    ExternalEvaluatorInviteModel.create({
            contextType: contextType,
            eventId: contextType === "event" ? contextId : null,
            presentationId: contextType === "presentation" ? contextId : null,
            name: name,
            email: email,
            tokenHash,
            expiresAt: expiresAt ?? null,
            // Seleção explícita guarda os pares já sem conflito; "todos" guarda vazio — vínculos novos entram sozinhos e o
            // conflito é refiltrado a cada acesso.
            targets: length > 0 ? allowed.map((pair) => ({ projectId: pair.projectId, formId: pair.formId })) : [],
            invitedById: inviterId,
        });

export const findFormsForExternalInviteTargets = (pairs: InviteTargetPair[]) =>
    FormModel.find({ _id: { $in: [...new Set(pairs.map((pair) => pair.formId))] } })
            .select("title")
            .lean()
            .exec();

export const findExternalEvaluatorInvitesForExternalInvites = (scope: { eventId: Types.ObjectId; presentationId?: undefined; } | { presentationId: Types.ObjectId; eventId?: undefined; }) =>
    ExternalEvaluatorInviteModel.find(scope).sort({ createdAt: -1 }).lean().exec();

export const aggregateEvaluationsForExternalInvites = (scope: { eventId: Types.ObjectId; presentationId?: undefined; } | { presentationId: Types.ObjectId; eventId?: undefined; }, invites: InviteRow[]) =>
    EvaluationModel.aggregate<{ _id: Types.ObjectId; count: number }>([
            { $match: { ...scope, "external.inviteId": { $in: invites.map((invite) => invite._id) }, status: "completed" } },
            { $group: { _id: "$external.inviteId", count: { $sum: 1 } } },
        ]);

export const findExternalEvaluatorInviteForFindInviteInContext = (inviteId: string, inviteContextFilter: { eventId: Types.ObjectId; presentationId?: undefined; } | { presentationId: Types.ObjectId; eventId?: undefined; }) =>
    ExternalEvaluatorInviteModel.findOne({ _id: inviteId, ...inviteContextFilter }).exec();
