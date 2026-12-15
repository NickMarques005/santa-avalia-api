// Consultas usadas por homeInsights.service (extraídas do service: só acesso a dados, sem regra).
import { AcademicEventModel } from "@domains/events/models/event.model";
import type { Types, FlattenMaps } from "mongoose";
import { ProjectResultModel } from "@domains/evaluations/models/projectResult.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { UserModel } from "@domains/users/models/user.model";
import type { AcademicEventDocument } from "../../events/models/event.model.types";
import { FormModel } from "@domains/forms/models/form.model";

export const findEventsForManagedEvents = (userId: Types.ObjectId) =>
    AcademicEventModel.find({
        memberIds: userId,
        isDeleted: { $ne: true },
        isArchived: { $ne: true },
      })
        .select("name status image isPublished updatedAt actualEndAt effectiveEndAt projectIds organizerIds settings.roles memberIds")
        .populate("memberIds", "_id uid role")
        .lean()
        .exec();

export const findProjectResultsForInsightsOverview = (inEvents: { $in: Types.ObjectId[]; }) =>
    ProjectResultModel.find({ eventId: inEvents, finalPercentage: { $ne: null } }).select("finalPercentage").lean().exec();

export const countProjectsForInsightsOverview = (inEvents: { $in: Types.ObjectId[]; }) =>
    ProjectModel.countDocuments({ eventId: inEvents, isPublished: true }).exec();

export const aggregateEvaluationsForInsightsOverview = (inEvents: { $in: Types.ObjectId[]; }) =>
    EvaluationModel.aggregate([
          { $match: { eventId: inEvents, discarded: { $ne: true } } },
          { $group: { _id: "$status", count: { $sum: 1 } } },
        ]);

export const aggregateEvaluationsForInsightsOverview2 = (inEvents: { $in: Types.ObjectId[]; }, RANKING_LIMIT: number) =>
    EvaluationModel.aggregate([
          { $match: { eventId: inEvents, discarded: { $ne: true }, evaluatorId: { $type: "objectId" } } },
          {
            $group: {
              _id: "$evaluatorId",
              total: { $sum: 1 },
              completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
              avgPercentage: { $avg: { $cond: [{ $eq: ["$status", "completed"] }, "$finalPercentage", null] } },
            },
          },
          { $match: { completed: { $gt: 0 } } },
          { $sort: { completed: -1, total: 1 } },
          { $limit: RANKING_LIMIT },
        ]);

export const findUsersForInsightsOverview = (evaluatorRows: any[]) =>
    UserModel.find({ _id: { $in: evaluatorRows.map((r: any) => r._id) } })
        .select("name avatar")
        .lean()
        .exec();

export const findEvaluationsForSubmissions = (eventIds: Types.ObjectId[], since: Date) =>
    EvaluationModel.find({
        eventId: { $in: eventIds },
        status: "completed",
        discarded: { $ne: true },
        submittedAt: { $gte: since },
      })
        .select("submittedAt")
        .sort({ submittedAt: 1 })
        .lean()
        .exec();

export const aggregateProjectResultsForEventAverages = (oids: Types.ObjectId[]) =>
    ProjectResultModel.aggregate([
          { $match: { eventId: { $in: oids }, finalPercentage: { $ne: null } } },
          { $group: { _id: "$eventId", sum: { $sum: "$finalPercentage" }, count: { $sum: 1 } } },
        ]);

export const aggregateProjectsForEventAverages = (oids: Types.ObjectId[]) =>
    ProjectModel.aggregate([
          { $match: { eventId: { $in: oids }, isPublished: true } },
          { $group: { _id: "$eventId", count: { $sum: 1 } } },
        ]);

// Projetos de cada evento, rascunhos inclusos (o card de "editados" é atalho de edição); excluído/arquivado fica de fora
export const aggregateProjectsForRecentlyEdited = (oids: Types.ObjectId[]) =>
    ProjectModel.aggregate<{ _id: Types.ObjectId; count: number }>([
          { $match: { eventId: { $in: oids }, isDeleted: false, isArchived: { $ne: true } } },
          { $group: { _id: "$eventId", count: { $sum: 1 } } },
        ]);

export const findEvaluationsForActiveEvaluations = (base: { discarded: { $ne: boolean; }; }, liveIds: Types.ObjectId[], select: string, limit: number) =>
    EvaluationModel.find({ ...base, eventId: { $in: liveIds }, status: "in_progress" })
            .select(select)
            .sort({ updatedAt: -1 })
            .limit(limit)
            .lean()
            .exec();

export const findEvaluationsForActiveEvaluations2 = (base: { discarded: { $ne: boolean; }; }, managed: (FlattenMaps<AcademicEventDocument> & Required<{ _id: Types.ObjectId; }> & { __v: number; })[], select: string, limit: number) =>
    EvaluationModel.find({ ...base, eventId: { $in: managed.map((e) => e._id) }, status: "completed" })
              .select(select)
              .sort({ submittedAt: -1 })
              .limit(limit)
              .lean()
              .exec();

export const findProjectsForActiveEvaluations = (uniqueValue: string[]) =>
    ProjectModel.find({ _id: { $in: uniqueValue } }).select("name image").lean().exec();

export const findFormsForActiveEvaluations = (uniqueValue: string[]) =>
    FormModel.find({ _id: { $in: uniqueValue } }).select("sections").lean().exec();

export const findUsersForActiveEvaluations = (uniqueValue: string[]) =>
    UserModel.find({ _id: { $in: uniqueValue } }).select("name avatar").lean().exec();
