import { Request } from "express";
import {
  TaskPriorityFilterValue,
  TaskSortValue,
  TaskStatusFilterValue,
} from "@app-types/features/task/task.query.types";

const STATUS_FILTER_VALUES: TaskStatusFilterValue[] = ["all", "todo", "in_progress", "blocked", "done", "cancelled"];
const PRIORITY_FILTER_VALUES: TaskPriorityFilterValue[] = ["all", "low", "medium", "high", "critical"];
const SORT_VALUES: TaskSortValue[] = ["recent", "oldest", "dueSoon"];

export function parseTaskStatusFilter(req: Request): TaskStatusFilterValue | undefined {
  const raw = req.query.status as string | undefined;
  if (!raw) return undefined;
  const normalized = String(raw).trim();
  return (STATUS_FILTER_VALUES as string[]).includes(normalized)
    ? (normalized as TaskStatusFilterValue)
    : undefined;
}

export function parseTaskPriorityFilter(req: Request): TaskPriorityFilterValue | undefined {
  const raw = req.query.priority as string | undefined;
  if (!raw) return undefined;
  const normalized = String(raw).trim();
  return (PRIORITY_FILTER_VALUES as string[]).includes(normalized)
    ? (normalized as TaskPriorityFilterValue)
    : undefined;
}

export function parseTaskSort(req: Request): TaskSortValue | undefined {
  const raw = req.query.sort as string | undefined;
  if (!raw) return undefined;
  const normalized = String(raw).trim();
  return (SORT_VALUES as string[]).includes(normalized) ? (normalized as TaskSortValue) : undefined;
}

export function parseTaskOverdueFilter(req: Request): boolean {
  return String(req.query.overdue ?? "").trim() === "true";
}

/** Aceita `eventId` repetido (`?eventId=a&eventId=b`) ou lista separada por vírgula. */
export function parseEventIdsFilter(req: Request): string[] | undefined {
  const raw = req.query.eventId;
  if (!raw) return undefined;
  const values = Array.isArray(raw) ? raw : String(raw).split(",");
  const ids = values.map((v) => String(v).trim()).filter(Boolean);
  return ids.length > 0 ? ids : undefined;
}

export function parseTaskLimit(req: Request, fallback: number, max: number): number {
  const parsed = Number(req.query.limit ?? fallback);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(max, Math.floor(parsed));
}
