import { ITask, TaskDocument } from "@app-types/models/task.model";
import { TaskPriorityFilterValue, TaskSortValue, TaskStatusFilterValue } from "@app-types/features/task/task.query.types";
import { FilterQuery, Query, Types } from "mongoose";
import { TaskModel } from "../models/task.model";

const ACTOR_SELECT = "_id name username avatar";

/** Populate padrão para assignees/assignedBy/confirmedBy — sempre as mesmas 3 refs de User. */
function withActorPopulate<T extends TaskDocument | TaskDocument[] | null>(
  query: Query<T, TaskDocument>,
): Query<T, TaskDocument> {
  return query
    .populate("assignees", ACTOR_SELECT)
    .populate("assignedBy", ACTOR_SELECT)
    .populate("confirmedBy", ACTOR_SELECT);
}

export const createTask = (payload: Partial<ITask> & { createdBy?: Types.ObjectId | null }) =>
  TaskModel.create(payload);

export const findTaskById = (id: string) =>
  withActorPopulate(TaskModel.findById(id).where({ isDeleted: false }));

export const findTaskByIdLean = (id: string) =>
  withActorPopulate(TaskModel.findById(id).where({ isDeleted: false })).lean();

export const updateTaskById = (id: string, updates: Record<string, unknown>) =>
  withActorPopulate(TaskModel.findByIdAndUpdate(id, { $set: updates }, { new: true }));

/**
 * Update atômico e posicional de um único item do checklist — não passa pelo
 * checklist inteiro, então dois assignees marcando itens diferentes ao mesmo
 * tempo não se sobrescrevem (motivo de existir um endpoint dedicado em vez de
 * reaproveitar updateTaskById). Retorna null se a task OU o item não existirem
 * (o service distingue os dois casos com uma busca prévia).
 */
export const updateChecklistItemById = (taskId: string, itemId: string, done: boolean) =>
  withActorPopulate(
    TaskModel.findOneAndUpdate(
      { _id: taskId, isDeleted: false, "checklist.id": itemId },
      { $set: { "checklist.$.done": done } },
      { new: true },
    ),
  );

export const softDeleteTaskById = (id: string, deletedBy?: Types.ObjectId | null) =>
  withActorPopulate(
    TaskModel.findByIdAndUpdate(
      id,
      { $set: { isDeleted: true, deletedAt: new Date(), deletedBy: deletedBy ?? null } },
      { new: true },
    ),
  );

type BaseFilterOpts = {
  status?: TaskStatusFilterValue;
  priority?: TaskPriorityFilterValue;
  overdueOnly?: boolean;
};

/** Aplica status/priority/overdue em cima de um filtro já preenchido com o escopo (personal/event). */
const applyCommonFilters = (
  query: FilterQuery<TaskDocument>,
  { status, priority, overdueOnly }: BaseFilterOpts,
): FilterQuery<TaskDocument> => {
  if (status && status !== "all") query.status = status;
  if (priority && priority !== "all") query.priority = priority;
  if (overdueOnly) {
    query.dueDate = { $lt: new Date() };
    if (!query.status) query.status = { $nin: ["done", "cancelled"] };
  }
  return query;
};

/**
 * `dueSoon` ordena por `dueDate` ascendente direto no banco — MongoDB coloca
 * `null` antes de qualquer data em ordem crescente, então tarefas sem prazo
 * aparecem primeiro (não é o "mais urgente primeiro" ideal). Aceitável como
 * primeira versão para a visão paginada; `/tasks/urgent` (não paginada, N
 * pequeno) faz o sort correto em memória — ver findActiveTasksForUser.
 */
const mapSortToDb = (sort?: TaskSortValue): Record<string, 1 | -1> => {
  switch (sort) {
    case "oldest":
      return { createdAt: 1, _id: 1 };
    case "dueSoon":
      return { dueDate: 1, createdAt: -1 };
    case "recent":
    default:
      return { createdAt: -1, _id: -1 };
  }
};

type PersonalListOpts = BaseFilterOpts & {
  createdBy: string;
  sort?: TaskSortValue;
  skip?: number;
  limit?: number;
};

const buildPersonalQuery = ({ createdBy, status, priority, overdueOnly }: PersonalListOpts): FilterQuery<TaskDocument> =>
  applyCommonFilters({ isDeleted: false, scope: "personal", createdBy }, { status, priority, overdueOnly });

export const findPersonalTasks = ({ sort, skip = 0, limit = 10, ...opts }: PersonalListOpts) =>
  withActorPopulate(
    TaskModel.find(buildPersonalQuery(opts))
      .sort(mapSortToDb(sort))
      .skip(skip)
      .limit(limit) as unknown as Query<TaskDocument[], TaskDocument>,
  ).lean();

export const countPersonalTasks = (opts: PersonalListOpts) => TaskModel.countDocuments(buildPersonalQuery(opts)).exec();

type EventScopedListOpts = BaseFilterOpts & {
  eventIds: string[];
  sort?: TaskSortValue;
  skip?: number;
  limit?: number;
};

const buildEventScopedQuery = ({ eventIds, status, priority, overdueOnly }: EventScopedListOpts): FilterQuery<TaskDocument> =>
  applyCommonFilters(
    { isDeleted: false, scope: { $in: ["event", "project"] }, eventId: { $in: eventIds } },
    { status, priority, overdueOnly },
  );

export const findEventScopedTasks = ({ sort, skip = 0, limit = 10, ...opts }: EventScopedListOpts) =>
  withActorPopulate(
    TaskModel.find(buildEventScopedQuery(opts))
      .sort(mapSortToDb(sort))
      .skip(skip)
      .limit(limit) as unknown as Query<TaskDocument[], TaskDocument>,
  ).lean();

export const countEventScopedTasks = (opts: EventScopedListOpts) =>
  TaskModel.countDocuments(buildEventScopedQuery(opts)).exec();

type AssignedListOpts = {
  assigneeId: string;
  status?: TaskStatusFilterValue;
  /** Recorte da checklist do Home: abertas + concluídas nos últimos N dias (updatedAt = quando virou done). */
  recentDoneDays?: number;
  /** Últimas concluídas primeiro (fallback da checklist) em vez da ordem por prazo. */
  latestFirst?: boolean;
  skip?: number;
  limit?: number;
};

// "Minhas tarefas" (pessoais + de evento/projeto atribuídas), opcionalmente no recorte da checklist.
const buildAssignedQuery = ({ assigneeId, status, recentDoneDays }: AssignedListOpts): FilterQuery<TaskDocument> => {
  const clauses: FilterQuery<TaskDocument>[] = [userTasksBaseFilter(assigneeId)];
  if (status && status !== "all") clauses.push({ status });
  if (recentDoneDays) {
    const since = new Date(Date.now() - recentDoneDays * 24 * 60 * 60 * 1000);
    clauses.push({ $or: [{ status: { $nin: ["done", "cancelled"] } }, { status: "done", updatedAt: { $gte: since } }] });
  }
  return { $and: clauses };
};

export const findAssignedTasksLean = ({ skip = 0, limit = 20, latestFirst, ...opts }: AssignedListOpts) => {
  return TaskModel.find(buildAssignedQuery(opts))
    .select("title dueDate priority status")
    .sort(latestFirst ? { updatedAt: -1 } : { dueDate: 1, createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean();
};

export const countAssignedTasks = (opts: AssignedListOpts) =>
  TaskModel.countDocuments(buildAssignedQuery(opts)).exec();

/**
 * Conjunto-base "tarefas do usuário" (RDN §0.7): pessoais criadas por ele OU
 * de evento/projeto onde ele é assignee. Usado por /tasks/urgent e
 * /tasks/overview-summary. Cap de 300 candidatas ativas — generoso para a
 * escala desta aplicação (ferramenta acadêmica, não SaaS de larga escala).
 */
export const findActiveTasksForUser = (actorObjectId: string, cap = 300) =>
  withActorPopulate(
    TaskModel.find({
      isDeleted: false,
      status: { $nin: ["done", "cancelled"] },
      $or: [
        { scope: "personal", createdBy: actorObjectId },
        { scope: { $in: ["event", "project"] }, assignees: actorObjectId },
      ],
    }).limit(cap) as unknown as Query<TaskDocument[], TaskDocument>,
  ).lean();

const userTasksBaseFilter = (actorObjectId: string): FilterQuery<TaskDocument> => ({
  isDeleted: false,
  $or: [
    { scope: "personal", createdBy: actorObjectId },
    { scope: { $in: ["event", "project"] }, assignees: actorObjectId },
  ],
});

export type TasksOverviewCounts = {
  pendingCount: number;
  criticalCount: number;
  dueTodayCount: number;
  newTasksCount: number;
  upcomingDueCount: number;
  overdueCount: number;
  doneCount: number;
  totalCount: number;
  donePrevPeriodCount: number;
  totalPrevPeriodCount: number;
};

/** Contagens cruas para TasksOverviewSummary — cálculo de taxas/heurísticas fica no service (RDN §0.7-0.9, "primeira versão"). */
export const getTasksOverviewCounts = async (actorObjectId: string): Promise<TasksOverviewCounts> => {
  const base = userTasksBaseFilter(actorObjectId);
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayEnd = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const sevenDaysAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);

  const [
    pendingCount,
    criticalCount,
    dueTodayCount,
    newTasksCount,
    upcomingDueCount,
    overdueCount,
    doneCount,
    totalCount,
    donePrevPeriodCount,
    totalPrevPeriodCount,
  ] = await Promise.all([
    TaskModel.countDocuments({ ...base, status: { $in: ["todo", "in_progress", "blocked"] } }).exec(),
    TaskModel.countDocuments({ ...base, priority: "critical", status: { $nin: ["done", "cancelled"] } }).exec(),
    TaskModel.countDocuments({
      ...base,
      dueDate: { $gte: todayStart, $lt: todayEnd },
      status: { $nin: ["done", "cancelled"] },
    }).exec(),
    TaskModel.countDocuments({ ...base, createdAt: { $gte: sevenDaysAgo } }).exec(),
    TaskModel.countDocuments({
      ...base,
      dueDate: { $gte: now, $lte: sevenDaysAhead },
      status: { $nin: ["done", "cancelled"] },
    }).exec(),
    TaskModel.countDocuments({ ...base, dueDate: { $lt: now }, status: { $nin: ["done", "cancelled"] } }).exec(),
    TaskModel.countDocuments({ ...base, status: "done", updatedAt: { $gte: thirtyDaysAgo } }).exec(),
    TaskModel.countDocuments({ ...base, createdAt: { $gte: thirtyDaysAgo } }).exec(),
    TaskModel.countDocuments({ ...base, status: "done", updatedAt: { $gte: sixtyDaysAgo, $lt: thirtyDaysAgo } }).exec(),
    TaskModel.countDocuments({ ...base, createdAt: { $gte: sixtyDaysAgo, $lt: thirtyDaysAgo } }).exec(),
  ]);

  return {
    pendingCount,
    criticalCount,
    dueTodayCount,
    newTasksCount,
    upcomingDueCount,
    overdueCount,
    doneCount,
    totalCount,
    donePrevPeriodCount,
    totalPrevPeriodCount,
  };
};

/** Conclusões (status "done") por semana, últimas N semanas — base de completionHistory. */
export const getWeeklyCompletionCounts = async (actorObjectId: string, weeks = 6) => {
  const base = userTasksBaseFilter(actorObjectId);
  const now = new Date();
  const since = new Date(now.getTime() - weeks * 7 * 24 * 60 * 60 * 1000);

  const rows = await TaskModel.aggregate([
    { $match: { ...base, status: "done", updatedAt: { $gte: since } } },
    {
      $group: {
        _id: { $dateTrunc: { date: "$updatedAt", unit: "week", startOfWeek: "monday" } },
        count: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  return rows.map((r: { _id: Date; count: number }) => ({ weekStart: r._id, count: r.count }));
};

export type EventPendingCounts = { pendingCount: number; overdueCount: number };

/** Rollup por evento — usado por /tasks/events-pending. */
export const getEventsPendingTaskCounts = async (eventIds: string[]): Promise<Map<string, EventPendingCounts>> => {
  if (eventIds.length === 0) return new Map();
  const now = new Date();

  const rows = await TaskModel.aggregate([
    {
      $match: {
        isDeleted: false,
        scope: { $in: ["event", "project"] },
        eventId: { $in: eventIds.map((id) => new Types.ObjectId(id)) },
        status: { $in: ["todo", "in_progress", "blocked"] },
      },
    },
    {
      $group: {
        _id: "$eventId",
        pendingCount: { $sum: 1 },
        overdueCount: { $sum: { $cond: [{ $and: ["$dueDate", { $lt: ["$dueDate", now] }] }, 1, 0] } },
      },
    },
  ]);

  return new Map(
    rows.map((r: { _id: Types.ObjectId; pendingCount: number; overdueCount: number }) => [
      String(r._id),
      { pendingCount: r.pendingCount, overdueCount: r.overdueCount },
    ]),
  );
};

export const TaskRepository = {
  create: createTask,
  findById: findTaskById,
  findByIdLean: findTaskByIdLean,
  updateById: updateTaskById,
  updateChecklistItemById,
  softDeleteById: softDeleteTaskById,
  findPersonal: findPersonalTasks,
  countPersonal: countPersonalTasks,
  findEventScoped: findEventScopedTasks,
  countEventScoped: countEventScopedTasks,
  findAssignedLean: findAssignedTasksLean,
  countAssigned: countAssignedTasks,
  findActiveForUser: findActiveTasksForUser,
  getOverviewCounts: getTasksOverviewCounts,
  getWeeklyCompletionCounts,
  getEventsPendingTaskCounts,
};
