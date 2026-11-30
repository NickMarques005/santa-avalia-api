// Consultas usadas por presentationLifecycleNotifications.service (extraídas do service: só acesso a dados, sem regra).
import { PresentationModel } from "../models/presentation.model";
import type { PresentationLean } from "../services/presentationLifecycleNotifications.service";
import { PresentationProjectModel } from "../models/presentationProject.model";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { UserModel } from "@domains/users/models/user.model";

export const findPresentationForPresentation = (presentationId: string) =>
    PresentationModel.findById(presentationId)
        .select("name image creatorId participants.userId startedAt finishedAt")
        .lean<PresentationLean>();

export const countPresentationProjectsForNotifyPresentationFinished = (presentationId: string) =>
    PresentationProjectModel.countDocuments({ presentationId });

export const countEvaluationsForNotifyPresentationFinished = (presentationId: string) =>
    EvaluationModel.countDocuments({ presentationId, status: "completed" });

export const findUsersForNotifyPresentationFinished = (recipients: string[]) =>
    UserModel.find({ _id: { $in: recipients } }).select("name email").lean();
