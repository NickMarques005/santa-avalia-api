import { Types } from "mongoose";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import { getRecentTaskActivityForEvents, TaskActivityLogEntry } from "@domains/activities/services/eventActivity.service";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import {
  AssignedTaskItemData,
  EventWithPendingTasks,
  Task,
  TaskPendingSeverity,
  TasksOverviewSummary,
} from "@app-types/features/task/task.types";
import {
  TaskPriorityFilterValue,
  TaskSortValue,
  TaskStatusFilterValue,
} from "@app-types/features/task/task.query.types";
import { TaskRepository } from "../repositories/task.repository";
import { fmt } from "./task.service";

export interface PagedResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const resolveActorObjectId = async (actorUid: string): Promise<string | null> => {
  const oid = await resolveUserObjectId(actorUid);
  return oid ? String(oid) : null;
};

const emptyPage = <T>(page: number, limit: number): PagedResult<T> => ({
  items: [],
  total: 0,
  page,
  limit,
  totalPages: 0,
});

/** Eventos onde o usuário é membro (organizador ou não) — fonte de "quais eventos ele pode ver". */
const getUserMemberEventIds = async (actorObjectId: string): Promise<string[]> => {
  const events = await AcademicEventModel.find({ memberIds: actorObjectId, isDeleted: false })
    .select("_id")
    .lean();
  return events.map((e) => String(e._id));
};

/** Anexa `event: {id,label,avatarUrl}` (computado, não persistido) para exibição em listas de equipe. */
const attachEventLabels = async (tasks: Task[]): Promise<Task[]> => {
  const eventIds = Array.from(new Set(tasks.filter((t) => t.eventId).map((t) => t.eventId as string)));
  if (eventIds.length === 0) return tasks;

  const events = await AcademicEventModel.find({ _id: { $in: eventIds } }).select("name image").lean();
  const map = new Map(
    events.map((e) => [String(e._id), { name: e.name as string, avatarUrl: (e as any).image?.url ?? null }]),
  );

  return tasks.map((t) => {
    if (!t.eventId) return t;
    const info = map.get(t.eventId);
    return info ? { ...t, event: { id: t.eventId, label: info.name, avatarUrl: info.avatarUrl } } : t;
  });
};

const getProjectCountMapForEvents = async (eventIds: string[]): Promise<Map<string, number>> => {
  if (eventIds.length === 0) return new Map();
  const rows = await ProjectModel.aggregate([
    { $match: { eventId: { $in: eventIds.map((id) => new Types.ObjectId(id)) }, isDeleted: false } },
    { $group: { _id: "$eventId", count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r: { _id: Types.ObjectId; count: number }) => [String(r._id), r.count]));
};

const formatDateRangeLabel = (start?: Date | string | null, end?: Date | string | null): string => {
  if (!start && !end) return "Sem data definida";
  const fmtDate = (d: Date | string) => new Date(d).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  if (start && end) return `${fmtDate(start)} - ${fmtDate(end)}`;
  return fmtDate((start ?? end) as Date | string);
};

const formatWeekLabel = (d: Date): string => new Date(d).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

// ---- GET /tasks/mine ----
export type PersonalListOpts = {
  page?: number;
  limit?: number;
  status?: TaskStatusFilterValue;
  priority?: TaskPriorityFilterValue;
  overdueOnly?: boolean;
  sort?: TaskSortValue;
};

export const listMyTasksService = async (actorUid: string, opts: PersonalListOpts): Promise<PagedResult<Task>> => {
  const { page = 1, limit = 10, ...filters } = opts;
  const actorObjectId = await resolveActorObjectId(actorUid);
  if (!actorObjectId) return emptyPage(page, limit);

  const skip = (page - 1) * limit;
  const [rawItems, total] = await Promise.all([
    TaskRepository.findPersonal({ createdBy: actorObjectId, ...filters, skip, limit }),
    TaskRepository.countPersonal({ createdBy: actorObjectId, ...filters }),
  ]);

  return { items: rawItems.map((d) => fmt<Task>(d)), total, page, limit, totalPages: Math.ceil(total / limit) };
};

// ---- GET /tasks/events ----
export type EventScopedListOpts = PersonalListOpts & { eventIds?: string[] };

export const listEventScopedTasksService = async (
  actorUid: string,
  opts: EventScopedListOpts,
): Promise<PagedResult<Task>> => {
  const { page = 1, limit = 10, eventIds: requestedEventIds, ...filters } = opts;
  const actorObjectId = await resolveActorObjectId(actorUid);
  if (!actorObjectId) return emptyPage(page, limit);

  const memberEventIds = await getUserMemberEventIds(actorObjectId);
  const eventIds = requestedEventIds?.length
    ? requestedEventIds.filter((id) => memberEventIds.includes(id))
    : memberEventIds;
  if (eventIds.length === 0) return emptyPage(page, limit);

  const skip = (page - 1) * limit;
  const [rawItems, total] = await Promise.all([
    TaskRepository.findEventScoped({ eventIds, ...filters, skip, limit }),
    TaskRepository.countEventScoped({ eventIds, ...filters }),
  ]);

  const items = await attachEventLabels(rawItems.map((d) => fmt<Task>(d)));
  return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
};

// ---- GET /tasks/assigned ----
export type AssignedListOpts = { page?: number; limit?: number; status?: TaskStatusFilterValue; recentDoneDays?: number };

// Checklist sem nada aberto nem concluído no recorte: em vez de zerar, mostra as últimas concluídas.
const CHECKLIST_FALLBACK_LIMIT = 5;

export const listAssignedTasksService = async (
  actorUid: string,
  opts: AssignedListOpts,
): Promise<PagedResult<AssignedTaskItemData> & { fallback?: "recentDone" }> => {
  const { page = 1, limit = 20, status, recentDoneDays } = opts;
  const actorObjectId = await resolveActorObjectId(actorUid);
  if (!actorObjectId) return emptyPage(page, limit);

  const skip = (page - 1) * limit;
  let [rawItems, total] = await Promise.all([
    TaskRepository.findAssignedLean({ assigneeId: actorObjectId, status, recentDoneDays, skip, limit }),
    TaskRepository.countAssigned({ assigneeId: actorObjectId, status, recentDoneDays }),
  ]);

  const useFallback = !!recentDoneDays && total === 0 && page === 1 && (!status || status === "all");
  if (useFallback) {
    rawItems = await TaskRepository.findAssignedLean({
      assigneeId: actorObjectId,
      status: "done",
      latestFirst: true,
      limit: CHECKLIST_FALLBACK_LIMIT,
    });
    total = rawItems.length;
  }

  const items: AssignedTaskItemData[] = rawItems.map((d) => ({
    id: String(d._id),
    title: d.title,
    dueDate: d.dueDate ? new Date(d.dueDate).toISOString() : null,
    priority: d.priority ?? undefined,
    status: d.status,
    completed: d.status === "done" || d.status === "cancelled",
  }));

  return {
    items,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
    ...(useFallback && items.length > 0 ? { fallback: "recentDone" as const } : {}),
  };
};

// ---- GET /tasks/urgent ----
const PRIORITY_WEIGHT: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };

export const listUrgentTasksService = async (actorUid: string, limit = 7): Promise<Task[]> => {
  const actorObjectId = await resolveActorObjectId(actorUid);
  if (!actorObjectId) return [];

  const candidates = await TaskRepository.findActiveForUser(actorObjectId);
  const sorted = candidates
    .map((d) => fmt<Task>(d))
    .sort((a, b) => {
      const aTime = a.dueDate ? new Date(a.dueDate).getTime() : Infinity;
      const bTime = b.dueDate ? new Date(b.dueDate).getTime() : Infinity;
      if (aTime !== bTime) return aTime - bTime;
      const aWeight = PRIORITY_WEIGHT[a.priority ?? ""] ?? 0;
      const bWeight = PRIORITY_WEIGHT[b.priority ?? ""] ?? 0;
      return bWeight - aWeight;
    });

  return attachEventLabels(sorted.slice(0, limit));
};

// ---- GET /tasks/overview-summary ----
const emptySummary = (): TasksOverviewSummary => ({
  pendingCount: 0,
  criticalCount: 0,
  dueTodayCount: 0,
  newTasksCount: 0,
  upcomingDueCount: 0,
  overdueCount: 0,
  completionRate: 0,
  completionDeltaPct: 0,
  completionHistory: [],
});

export const getTasksOverviewSummaryService = async (actorUid: string): Promise<TasksOverviewSummary> => {
  const actorObjectId = await resolveActorObjectId(actorUid);
  if (!actorObjectId) return emptySummary();

  const [counts, weekly] = await Promise.all([
    TaskRepository.getOverviewCounts(actorObjectId),
    TaskRepository.getWeeklyCompletionCounts(actorObjectId, 6),
  ]);

  const completionRate = counts.totalCount > 0 ? Math.round((counts.doneCount / counts.totalCount) * 100) : 0;
  const prevRate =
    counts.totalPrevPeriodCount > 0 ? Math.round((counts.donePrevPeriodCount / counts.totalPrevPeriodCount) * 100) : 0;

  return {
    pendingCount: counts.pendingCount,
    criticalCount: counts.criticalCount,
    dueTodayCount: counts.dueTodayCount,
    newTasksCount: counts.newTasksCount,
    upcomingDueCount: counts.upcomingDueCount,
    overdueCount: counts.overdueCount,
    completionRate,
    completionDeltaPct: completionRate - prevRate,
    completionHistory: weekly.map((w) => ({ label: formatWeekLabel(w.weekStart), value: w.count })),
  };
};

// ---- GET /tasks/events-pending ----
export const listEventsWithPendingTasksService = async (actorUid: string): Promise<EventWithPendingTasks[]> => {
  const actorObjectId = await resolveActorObjectId(actorUid);
  if (!actorObjectId) return [];

  const memberEventIds = await getUserMemberEventIds(actorObjectId);
  if (memberEventIds.length === 0) return [];

  const [countsMap, events, projectCountMap] = await Promise.all([
    TaskRepository.getEventsPendingTaskCounts(memberEventIds),
    AcademicEventModel.find({ _id: { $in: memberEventIds }, isDeleted: false })
      .select("name image effectiveStartAt effectiveEndAt")
      .lean(),
    getProjectCountMapForEvents(memberEventIds),
  ]);

  return events
    .map((ev) => {
      const id = String(ev._id);
      const counts = countsMap.get(id) ?? { pendingCount: 0, overdueCount: 0 };
      const severity: TaskPendingSeverity =
        counts.overdueCount > 0 ? "critical" : counts.pendingCount > 0 ? "warning" : "neutral";
      return {
        id,
        name: ev.name as string,
        avatarUrl: (ev as any).image?.url ?? null,
        dateRangeLabel: formatDateRangeLabel((ev as any).effectiveStartAt, (ev as any).effectiveEndAt),
        projectCount: projectCountMap.get(id) ?? 0,
        pendingTasksCount: counts.pendingCount,
        severity,
      };
    })
    .filter((e) => e.pendingTasksCount > 0)
    .sort((a, b) => b.pendingTasksCount - a.pendingTasksCount);
};

// ---- GET /tasks/recent-activity ----
export const listRecentTaskActivityService = async (actorUid: string, limit = 10): Promise<TaskActivityLogEntry[]> => {
  const actorObjectId = await resolveActorObjectId(actorUid);
  if (!actorObjectId) return [];

  const memberEventIds = await getUserMemberEventIds(actorObjectId);
  if (memberEventIds.length === 0) return [];

  return getRecentTaskActivityForEvents(memberEventIds, limit);
};

export const TaskQueriesService = {
  listMyTasksService,
  listEventScopedTasksService,
  listAssignedTasksService,
  listUrgentTasksService,
  getTasksOverviewSummaryService,
  listEventsWithPendingTasksService,
  listRecentTaskActivityService,
};
