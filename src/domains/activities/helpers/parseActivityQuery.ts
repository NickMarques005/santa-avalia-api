import { Request } from "express";
import { ActivityEntityType, EventActivityScope } from "@app-types/features/activity/activity.types";
import { ResourceActivityPeriodKey } from "@app-types/features/activity/resourceActivity.types";

const SCOPE_VALUES: EventActivityScope[] = [
  "event-info",
  "project",
  "evaluation",
  "manage-user",
  "form-builder",
  "form",
  "event-settings",
  "resource",
  "report",
  "default",
  "task",
  "discipline",
];

const ENTITY_TYPE_VALUES: ActivityEntityType[] = [...SCOPE_VALUES, "system", "notification", "user"];

const RESOURCE_PERIOD_VALUES: ResourceActivityPeriodKey[] = ["last7days", "last30days", "all"];

export function parseActivityScope(req: Request): EventActivityScope | undefined {
  const raw = req.query.scope as string | undefined;
  if (!raw || raw === "all") return undefined;
  return (SCOPE_VALUES as string[]).includes(raw) ? (raw as EventActivityScope) : undefined;
}

/** `/activities/mine` — filtro mais amplo que `EventActivityScope` (inclui "user"/"system"/"notification"). */
export function parseActivityEntityFilter(req: Request): ActivityEntityType | undefined {
  const raw = req.query.scope as string | undefined;
  if (!raw || raw === "all") return undefined;
  return (ENTITY_TYPE_VALUES as string[]).includes(raw) ? (raw as ActivityEntityType) : undefined;
}

/** `?feed=live` → só as atividades do evento em andamento (ver `LIVE_FEED_ACTIVITY_KINDS`). */
export function parseActivityFeed(req: Request): "live" | undefined {
  return (req.query.feed as string | undefined) === "live" ? "live" : undefined;
}

export function parseActivitySort(req: Request): "recent" | "oldest" {
  return (req.query.sort as string | undefined) === "oldest" ? "oldest" : "recent";
}

export function parseActivitySearch(req: Request): string | undefined {
  const trimmed = (req.query.search as string | undefined)?.trim();
  return trimmed ? trimmed.slice(0, 200) : undefined;
}

export function parseActivityUnreadOnly(req: Request): boolean {
  return String(req.query.unreadOnly ?? "").trim() === "true";
}

export function parseActivityDateParam(req: Request, key: "startDate" | "endDate"): string | undefined {
  const raw = req.query[key] as string | undefined;
  if (!raw) return undefined;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function parseResourceActivityPeriod(req: Request): ResourceActivityPeriodKey {
  const raw = req.query.period as string | undefined;
  return (RESOURCE_PERIOD_VALUES as string[]).includes(raw ?? "") ? (raw as ResourceActivityPeriodKey) : "last7days";
}
