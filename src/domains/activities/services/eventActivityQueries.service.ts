import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import * as activityRepo from "../repositories/eventActivity.repository";
import * as lastSeenRepo from "../repositories/activityLastSeen.repository";
import {
  EventActivity,
  EventActivityScope,
  LIVE_FEED_ACTIVITY_KINDS,
} from "@app-types/features/activity/activity.types";
import {
  ResourceActivityAction,
  ResourceActivityEvent,
  ResourceActivityKind,
  ResourceActivityPeriodKey,
} from "@app-types/features/activity/resourceActivity.types";
import { resolveActivityMessage } from "../helpers/coalescedActivityMessage.helper";

export interface ActivityFeedFilters {
  page?: number;
  limit?: number;
  scope?: EventActivityScope;
  feed?: "live";
  search?: string;
  sort?: "recent" | "oldest";
  unreadOnly?: boolean;
  startDate?: string;
  endDate?: string;
}

export interface PagedActivities {
  items: EventActivity[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ActivityStats {
  total: number;
  unread: number;
  byScope: Partial<Record<EventActivityScope, number>>;
}

const fmtActivity = (doc: any): EventActivity => ({
  id: String(doc._id),
  message: resolveActivityMessage(doc),
  actor: doc.actor ?? undefined,
  severity: doc.severity,
  createdAt: (doc.createdAt as Date).toISOString(),
  entity: doc.entity,
  activityType: "event",
  kind: doc.kind,
  scope: doc.scope,
  eventId: String(doc.eventId),
  resources: doc.resources ?? undefined,
});

const resolveUnreadContext = async (
  userObjectId: string,
  scope: "global" | "event",
  eventId: string | undefined,
) => {
  const doc = await lastSeenRepo.findLastSeen(userObjectId, scope, eventId);
  return {
    lastSeenAt: doc ? (doc.lastSeenAt as unknown as Date) : new Date(0),
    unmarkedActivityIds: doc?.unmarkedActivityIds ?? [],
  };
};

const emptyPage = (page: number, limit: number): PagedActivities => ({
  items: [],
  total: 0,
  page,
  limit,
  totalPages: 0,
});

const buildPage = async (
  eventIds: string[],
  filters: ActivityFeedFilters,
  unreadCtx?: { lastSeenAt: Date; unmarkedActivityIds: string[] },
): Promise<PagedActivities> => {
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 20));
  if (eventIds.length === 0) return emptyPage(page, limit);

  const { items, total } = await activityRepo.findEventActivitiesPaged(
    {
      eventIds,
      scope: filters.scope,
      kinds: filters.feed === "live" ? LIVE_FEED_ACTIVITY_KINDS : undefined,
      search: filters.search,
      startDate: filters.startDate ? new Date(filters.startDate) : undefined,
      endDate: filters.endDate ? new Date(filters.endDate) : undefined,
    },
    { page, limit, sort: filters.sort ?? "recent" },
    filters.unreadOnly ? unreadCtx : undefined,
  );

  return { items: items.map(fmtActivity), total, page, limit, totalPages: Math.ceil(total / limit) };
};

export const listEventActivitiesService = async (
  actorUid: string,
  eventId: string,
  filters: ActivityFeedFilters,
): Promise<PagedActivities> => {
  const userObjectId = await resolveUserObjectId(actorUid);
  const unreadCtx =
    filters.unreadOnly && userObjectId ? await resolveUnreadContext(String(userObjectId), "event", eventId) : undefined;
  return buildPage([eventId], filters, unreadCtx);
};

const buildStats = async (
  eventIds: string[],
  unreadCtx: { lastSeenAt: Date; unmarkedActivityIds: string[] },
): Promise<ActivityStats> => {
  if (eventIds.length === 0) return { total: 0, unread: 0, byScope: {} };

  const [scopeRows, total, unread] = await Promise.all([
    activityRepo.getScopeCounts({ eventIds }),
    activityRepo.countEventActivities({ eventIds }),
    activityRepo.countEventActivities({ eventIds }, unreadCtx),
  ]);

  const byScope: Partial<Record<EventActivityScope, number>> = {};
  for (const row of scopeRows) byScope[row._id] = row.count;

  return { total, unread, byScope };
};

export const getEventActivityStatsService = async (actorUid: string, eventId: string): Promise<ActivityStats> => {
  const userObjectId = await resolveUserObjectId(actorUid);
  const unreadCtx = userObjectId
    ? await resolveUnreadContext(String(userObjectId), "event", eventId)
    : { lastSeenAt: new Date(0), unmarkedActivityIds: [] };
  return buildStats([eventId], unreadCtx);
};

// =====================================================================
// Linha do tempo de atividade de recursos (EditOverviewResourcePage).
// Reaproveita EventActivity (scopes de recurso), reshapeado para o
// contrato ResourceActivityEvent — best-effort: a ação é derivada do
// sufixo do `kind`, sem uma tabela kind→action dedicada no RDN.
// =====================================================================

const RESOURCE_TIMELINE_SCOPES: EventActivityScope[] = ["project", "form", "discipline", "evaluation", "report"];

const resolveResourceAction = (kind: string): ResourceActivityAction => {
  if (kind.endsWith("published")) return "published";
  if (kind.endsWith("generated")) return "generated";
  if (kind.endsWith("submitted") || kind.endsWith("completed")) return "completed";
  if (kind.endsWith("created")) return "created";
  return "updated";
};

const resolveResourcePeriodStart = (period: ResourceActivityPeriodKey): Date | undefined => {
  const now = Date.now();
  if (period === "last7days") return new Date(now - 7 * 24 * 60 * 60 * 1000);
  if (period === "last30days") return new Date(now - 30 * 24 * 60 * 60 * 1000);
  return undefined;
};

const resolveResourceId = (resources: Record<string, string | undefined> | undefined): string => {
  if (!resources) return "";
  return (
    resources.projectId ?? resources.formId ?? resources.disciplineId ?? resources.evaluationId ?? resources.reportId ?? ""
  );
};

export const getResourceActivityTimelineService = async (
  eventId: string,
  period: ResourceActivityPeriodKey,
): Promise<ResourceActivityEvent[]> => {
  const startDate = resolveResourcePeriodStart(period);
  const docs = await activityRepo.findResourceScopedActivities(eventId, RESOURCE_TIMELINE_SCOPES, startDate);

  return docs.map((doc: any) => ({
    id: String(doc._id),
    kind: doc.scope as ResourceActivityKind,
    action: resolveResourceAction(doc.kind),
    resourceId: resolveResourceId(doc.resources),
    resourceName: doc.entity?.label ?? "",
    actorName: doc.actor?.name,
    actorAvatarUrl: doc.actor?.avatarUrl ?? null,
    occurredAt: (doc.createdAt as Date).toISOString(),
  }));
};
