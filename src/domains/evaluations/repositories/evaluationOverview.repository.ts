import { FilterQuery, Types } from "mongoose";
import { EvaluationDocument } from "@domains/evaluations/models/evaluation.model.types";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { FormAssignmentModel } from "@domains/formAssignments/models/formAssignment.model";
import { EvaluationModel } from "../models/evaluation.model";
import { ProjectResultModel } from "../models/projectResult.model";

/**
 * Leituras da visão geral das avaliações (`/evaluations/overview/*`) — projeções enxutas, só o que os agregados usam.
 */

/**
 * Eventos publicados dos quais o usuário é membro, com `uid`/`role` dos membros e as permissões por cargo
 * (`settings.roles`) — o que `checkEventPermission` precisa para decidir se ele vê o evento inteiro ou só o que é dele.
 */
export const findOverviewMemberEvents = (userId: Types.ObjectId) =>
  AcademicEventModel.find({
    memberIds: userId,
    isPublished: true,
    isDeleted: { $ne: true },
    isArchived: { $ne: true },
  })
    .select(
      "name slug status image.url organizerIds memberIds settings.roles effectiveStartAt effectiveEndAt extendedEndAt actualStartAt actualEndAt",
    )
    .populate({ path: "memberIds", select: "_id uid role" })
    .lean()
    .exec();

export interface OverviewRowsScope {
  /** Eventos em que entram TODAS as avaliações (o usuário gerencia o evento). */
  allEventIds: Types.ObjectId[];
  /** Eventos em que entram só as avaliações do próprio usuário. */
  ownEventIds: Types.ObjectId[];
  userId: Types.ObjectId;
}

/** Avaliações do recorte (descartadas ficam fora de tudo: não contam em taxa, média nem progresso). */
export const findOverviewEvaluationRows = (scope: OverviewRowsScope) => {
  const branches: FilterQuery<EvaluationDocument>[] = [];
  if (scope.allEventIds.length) branches.push({ eventId: { $in: scope.allEventIds } });
  if (scope.ownEventIds.length) branches.push({ eventId: { $in: scope.ownEventIds }, evaluatorId: scope.userId });
  if (!branches.length) return Promise.resolve([]);

  return EvaluationModel.find({ contextType: "event", discarded: { $ne: true }, $or: branches })
    .select("eventId evaluatorId external invite status createdAt updatedAt submittedAt finalPercentage")
    .lean()
    .exec();
};

/** Vínculos (projeto × formulário) por evento e quantos estão sem nenhum avaliador designado. */
export const aggregateAssignmentCoverage = (eventIds: Types.ObjectId[]) =>
  eventIds.length
    ? FormAssignmentModel.aggregate<{ _id: Types.ObjectId; total: number; withoutEvaluator: number }>([
        { $match: { eventId: { $in: eventIds } } },
        {
          $group: {
            _id: "$eventId",
            total: { $sum: 1 },
            withoutEvaluator: { $sum: { $cond: [{ $eq: [{ $size: { $ifNull: ["$gradedEvaluators", []] } }, 0] }, 1, 0] } },
          },
        },
      ])
    : Promise.resolve([]);

/** Avaliações sinalizadas como outlier na consolidação (por evento) — o resultado já guarda os ids por formulário. */
export const aggregateOutlierCounts = (eventIds: Types.ObjectId[]) =>
  eventIds.length
    ? ProjectResultModel.aggregate<{ _id: Types.ObjectId; count: number }>([
        { $match: { eventId: { $in: eventIds } } },
        { $unwind: "$perFormScores" },
        { $group: { _id: "$eventId", count: { $sum: { $size: { $ifNull: ["$perFormScores.outlierEvaluationIds", []] } } } } },
      ])
    : Promise.resolve([]);

export const EvaluationOverviewRepository = {
  findOverviewMemberEvents,
  findOverviewEvaluationRows,
  aggregateAssignmentCoverage,
  aggregateOutlierCounts,
};
