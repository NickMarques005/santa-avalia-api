import { PipelineStage, Types } from "mongoose";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { EventMembershipModel } from "@domains/events/models/eventMembership.model";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { ReportModel } from "@domains/reports/models/report.model";
import { EventStatus } from "@app-types/features/event/event.structure.types";

/**
 * Queries do perfil (stats e eventos). O filtro de visibilidade do evento vem PRONTO do service
 * (`buildProfileEventFilter`); aqui só se acrescenta "o usuário é membro ou organizador".
 * Todo `$project` é whitelist — nada de `settings`/`memberIds` saindo do banco.
 */

const membershipMatch = (userId: Types.ObjectId) => ({
  $or: [{ memberIds: userId }, { organizerIds: userId }],
});

export interface ProfileEventCountsRow {
  total: number;
  ongoing: number;
  finished: number;
  organized: number;
}

const statusCount = (statuses: readonly string[]) => ({
  $sum: { $cond: [{ $in: ["$status", statuses] }, 1, 0] },
});

/** Contagens de eventos do usuário numa única agregação. */
export async function aggregateProfileEventCounts(
  userId: Types.ObjectId,
  filter: Record<string, unknown>,
  statuses: { ongoing: readonly string[]; finished: readonly string[] },
): Promise<ProfileEventCountsRow> {
  const [row] = await AcademicEventModel.aggregate<ProfileEventCountsRow>([
    { $match: { $and: [filter, membershipMatch(userId)] } },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        ongoing: statusCount(statuses.ongoing),
        finished: statusCount(statuses.finished),
        organized: { $sum: { $cond: [{ $in: [userId, { $ifNull: ["$organizerIds", []] }] }, 1, 0] } },
      },
    },
    { $project: { _id: 0, total: 1, ongoing: 1, finished: 1, organized: 1 } },
  ]).exec();
  return row ?? { total: 0, ongoing: 0, finished: 0, organized: 0 };
}

/** Eventos onde o usuário tem avaliações designadas, em qualquer status (não depende de ainda ser membro). */
export const findEvaluationEventIds = async (evaluatorId: Types.ObjectId): Promise<Types.ObjectId[]> =>
  EvaluationModel.distinct("eventId", {
    evaluatorId,
    discarded: { $ne: true },
    eventId: { $ne: null },
  }).exec() as Promise<Types.ObjectId[]>;

/** Dos ids dados, só os eventos que passam no filtro de visibilidade. */
export const filterVisibleEventIds = async (
  ids: Types.ObjectId[],
  filter: Record<string, unknown>,
): Promise<Types.ObjectId[]> => {
  if (ids.length === 0) return [];
  return AcademicEventModel.distinct("_id", { $and: [filter, { _id: { $in: ids } }] }).exec() as Promise<
    Types.ObjectId[]
  >;
};

const isCompleted = { $eq: ["$status", "completed"] };
/** Só avaliações concluídas COM nota entram na média (`null` = sem nota, nunca 0). */
const hasScore = { $and: [isCompleted, { $isNumber: "$finalPercentage" }] };
const countIf = (cond: unknown) => ({ $sum: { $cond: [cond, 1, 0] } });

/** Média de `finalPercentage` (0–100) na escala 0–10, com 1 casa; `null` sem nenhuma nota. */
export const toAverageScore = (scoreSum: number, scoreCount: number): number | null =>
  scoreCount > 0 ? Math.round(scoreSum / scoreCount) / 10 : null;

export interface ProfileEvaluationStatsRow {
  /** Avaliações designadas (todas as não descartadas, de qualquer status). */
  assigned: number;
  completed: number;
  /** Projetos distintos avaliados (concluídas). */
  projects: number;
  /** Eventos distintos com avaliação concluída. */
  events: number;
  averageScore: number | null;
}

export async function aggregateProfileEvaluationStats(
  evaluatorId: Types.ObjectId,
  eventIds: Types.ObjectId[],
): Promise<ProfileEvaluationStatsRow> {
  if (eventIds.length === 0) return { assigned: 0, completed: 0, projects: 0, events: 0, averageScore: null };
  const [row] = await EvaluationModel.aggregate<{
    assigned: number;
    completed: number;
    projectIds: Types.ObjectId[];
    eventIds: Types.ObjectId[];
    scoreSum: number;
    scoreCount: number;
  }>([
    { $match: { evaluatorId, discarded: { $ne: true }, eventId: { $in: eventIds } } },
    {
      $group: {
        _id: null,
        assigned: { $sum: 1 },
        completed: countIf(isCompleted),
        projectIds: { $addToSet: { $cond: [isCompleted, "$projectId", null] } },
        eventIds: { $addToSet: { $cond: [isCompleted, "$eventId", null] } },
        scoreSum: { $sum: { $cond: [hasScore, "$finalPercentage", 0] } },
        scoreCount: countIf(hasScore),
      },
    },
  ]).exec();
  return {
    assigned: row?.assigned ?? 0,
    completed: row?.completed ?? 0,
    projects: row?.projectIds.filter(Boolean).length ?? 0,
    events: row?.eventIds.filter(Boolean).length ?? 0,
    averageScore: toAverageScore(row?.scoreSum ?? 0, row?.scoreCount ?? 0),
  };
}

export interface ProfileEventEvaluationRow {
  assigned: number;
  completed: number;
  averageScore: number | null;
  /** Envio mais recente (`submittedAt`, ou `updatedAt` nas antigas); `null` sem nenhuma concluída. */
  lastCompletedAt: Date | null;
}

/** Progresso da pessoa em cada evento da página: `eventId → designadas/concluídas/média`. */
export async function aggregateProfileEvaluationsByEvent(
  evaluatorId: Types.ObjectId,
  eventIds: Types.ObjectId[],
): Promise<Map<string, ProfileEventEvaluationRow>> {
  if (eventIds.length === 0) return new Map();
  const rows = await EvaluationModel.aggregate<{
    _id: Types.ObjectId;
    assigned: number;
    completed: number;
    scoreSum: number;
    scoreCount: number;
    lastCompletedAt: Date | null;
  }>([
    { $match: { evaluatorId, discarded: { $ne: true }, eventId: { $in: eventIds } } },
    {
      $group: {
        _id: "$eventId",
        assigned: { $sum: 1 },
        completed: countIf(isCompleted),
        scoreSum: { $sum: { $cond: [hasScore, "$finalPercentage", 0] } },
        scoreCount: countIf(hasScore),
        lastCompletedAt: { $max: { $cond: [isCompleted, { $ifNull: ["$submittedAt", "$updatedAt"] }, null] } },
      },
    },
  ]).exec();
  return new Map(
    rows.map((r) => [
      String(r._id),
      {
        assigned: r.assigned,
        completed: r.completed,
        averageScore: toAverageScore(r.scoreSum, r.scoreCount),
        lastCompletedAt: r.lastCompletedAt ?? null,
      },
    ]),
  );
}

/** Relatórios salvos (persistidos) do usuário; os efêmeros expiram em 1h e não contam. */
export const countPersistedReportsByUser = (userId: Types.ObjectId): Promise<number> =>
  ReportModel.countDocuments({ createdBy: userId, status: "persisted", isDeleted: { $ne: true } }).exec();

export interface ProfileEventRow {
  _id: Types.ObjectId;
  slug: string;
  name: string;
  image?: { url?: string | null } | null;
  status: EventStatus;
  effectiveStartAt?: Date | null;
  effectiveEndAt?: Date | null;
  extendedEndAt?: Date | null;
  location?: { name?: string | null } | null;
  memberCount: number;
  isOrganizer: boolean;
  visibility?: string | null;
  /** `settings.display.showProjects` — só `false` esconde a contagem de projetos para visitantes. */
  showProjects?: boolean | null;
}

const matchEvents = (userId: Types.ObjectId, filter: Record<string, unknown>) => ({
  $and: [filter, membershipMatch(userId)],
});

export const countProfileEvents = (userId: Types.ObjectId, filter: Record<string, unknown>): Promise<number> =>
  AcademicEventModel.countDocuments(matchEvents(userId, filter)).exec();

/** Ordem do perfil: em andamento → agendados → encerrados → cancelados (os últimos, por fim). */
const STATUS_RANK = { in_progress: 0, upcoming: 1, closed: 2, completed: 2, cancelled: 3 } as const;

/**
 * Dentro de cada grupo: agendados do mais próximo ao mais distante; os demais do mais recente ao mais antigo.
 * (`$toLong` da data, com sinal trocado nos que ordenam decrescente, para um único sort ascendente.)
 */
const SORT_STAGES: PipelineStage[] = [
  {
    $addFields: {
      _rank: { $switch: { branches: Object.entries(STATUS_RANK).map(([status, rank]) => ({ case: { $eq: ["$status", status] }, then: rank })), default: 9 } },
      _startMs: { $toLong: { $ifNull: ["$effectiveStartAt", new Date(0)] } },
    },
  },
  { $addFields: { _order: { $cond: [{ $eq: ["$status", "upcoming"] }, "$_startMs", { $multiply: ["$_startMs", -1] }] } } },
  { $sort: { _rank: 1, _order: 1, _id: 1 } },
];

export async function findProfileEventsPage(input: {
  userId: Types.ObjectId;
  filter: Record<string, unknown>;
  skip: number;
  limit: number;
}): Promise<ProfileEventRow[]> {
  return AcademicEventModel.aggregate<ProfileEventRow>([
    { $match: matchEvents(input.userId, input.filter) },
    ...SORT_STAGES,
    { $skip: input.skip },
    { $limit: input.limit },
    {
      $project: {
        _id: 1,
        slug: 1,
        name: 1,
        "image.url": 1,
        status: 1,
        effectiveStartAt: 1,
        effectiveEndAt: 1,
        extendedEndAt: 1,
        "location.name": 1,
        memberCount: { $size: { $ifNull: ["$memberIds", []] } },
        isOrganizer: { $in: [input.userId, { $ifNull: ["$organizerIds", []] }] },
        visibility: "$settings.visibility",
        showProjects: "$settings.display.showProjects",
      },
    },
  ]).exec();
}

/** `joinedAt` do vínculo (auditoria) por evento; ausente em vínculos antigos. */
export async function findJoinedAtByEvent(
  userId: Types.ObjectId,
  eventIds: Types.ObjectId[],
): Promise<Map<string, Date>> {
  if (eventIds.length === 0) return new Map();
  const rows = await EventMembershipModel.find({ userId, eventId: { $in: eventIds } })
    .select({ eventId: 1, joinedAt: 1 })
    .lean()
    .exec();
  return new Map(rows.map((row) => [String(row.eventId), row.joinedAt]));
}
