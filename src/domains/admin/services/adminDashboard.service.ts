import { Types } from "mongoose";
import { REPORT_TYPES } from "@domains/reports/models/report.model.types";
import { loadLiveDashboard } from "@domains/events/services/eventLiveDashboard.service";
import { countEvaluationProgressByEventIds } from "@domains/evaluations/repositories/evaluations.repository";
import { resolveOwnerAwards } from "@domains/awards/services/award.service";
import * as repo from "../repositories/adminDashboard.repository";
import { mapToAdminEventItems } from "../helpers/adminEvent.helper";
import {
  type AttentionType,
  type DashboardPeriod,
  type DashboardRange,
  RESULTS_PENDING_AFTER_MS,
  classifyEventAttention,
  compareAttention,
  countPendingProjects,
  percent,
  resolveDashboardRange,
} from "../helpers/adminDashboard.helper";

const ATTENTION_LIMIT = 20;
const PENDING_TOP_EVENTS = 5;

/** Todos os inícios de bucket da janela, para o gráfico ter o eixo completo mesmo sem dado. */
const bucketStarts = (range: DashboardRange): Date[] => {
  const starts: Date[] = [];
  const cursor = new Date(range.from);
  while (cursor <= range.to) {
    starts.push(new Date(cursor));
    if (range.unit === "hour") cursor.setUTCHours(cursor.getUTCHours() + 1);
    else if (range.unit === "day") cursor.setUTCDate(cursor.getUTCDate() + 1);
    else cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  // "year" vai de jan a dez: completa os meses que ainda não chegaram.
  if (
    range.unit === "month" &&
    range.from.getUTCMonth() === 0 &&
    range.from.getUTCDate() === 1
  ) {
    while (starts.length < 12) {
      const last = starts[starts.length - 1];
      starts.push(
        new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1, 1)),
      );
    }
  }
  return starts;
};

const fillBuckets = <T extends object>(
  range: DashboardRange,
  rows: (T & { _id: Date })[],
  empty: T,
): (T & { start: string })[] => {
  const byStart = new Map(
    rows.map(({ _id, ...rest }) => [
      new Date(_id).getTime(),
      rest as unknown as T,
    ]),
  );
  return bucketStarts(range).map((start) => ({
    ...(byStart.get(start.getTime()) ?? empty),
    start: start.toISOString(),
  }));
};

const toDate = (value: unknown): Date | null =>
  value ? new Date(value as string | Date) : null;

export const adminDashboardService = {
  getStats: (now = new Date()) => repo.getDashboardCounts(now),

  async getEvaluationsTimeline(period: DashboardPeriod, now = new Date()) {
    const range = resolveDashboardRange(period, now);
    const rows = await repo.aggregateSubmissionBuckets(range);
    const buckets = fillBuckets(range, rows, { count: 0 });
    return {
      period,
      unit: range.unit,
      buckets,
      total: rows.reduce((sum, row) => sum + row.count, 0),
    };
  },

  async getUserActivity(period: DashboardPeriod, now = new Date()) {
    const range = resolveDashboardRange(period, now);
    const { buckets, totals } = await repo.aggregateUsage(range);
    return {
      period,
      unit: range.unit,
      buckets: fillBuckets(range, buckets, {
        logins: 0,
        activeUsers: 0,
        formsEdited: 0,
      }),
      totals,
    };
  },

  /** Acervo sempre presente + faixa "Agora" (`live`) só com evento/apresentação em andamento. */
  async getFormsOverview(now = new Date()) {
    const events = await repo.findInProgressEvents();
    const [collection, liveForms] = await Promise.all([
      repo.getFormsCollection(now),
      repo.getLiveForms(events.map((event) => event._id as Types.ObjectId)),
    ]);
    const countOf = (type: string) =>
      collection.byType.find((row) => row._id === type)?.count ?? 0;
    const byType = {
      single: countOf("single"),
      event: countOf("event"),
      presentation: countOf("presentation"),
    };
    const hasLive = events.length > 0 || liveForms.presentations > 0;
    return {
      total: byType.single + byType.event + byType.presentation,
      createdLast30Days: collection.createdLast30Days,
      byType,
      staleDrafts: collection.staleDrafts,
      trashExpiringSoon: collection.trashExpiringSoon,
      templates: collection.templates,
      live: hasLive
        ? {
            forms: liveForms.eventForms + liveForms.presentationForms,
            events: events.length,
            presentations: liveForms.presentations,
            responseRate: percent(
              liveForms.progress.completed,
              liveForms.progress.total,
            ),
          }
        : null,
    };
  },

  /** Projetos por etapa do evento + insights dos terminados; `live` = sem avaliação iniciada nos em andamento. */
  async getProjectsOverview(now = new Date()) {
    const [stageRows, finishedEvents, liveEvents] = await Promise.all([
      repo.aggregateProjectsByEventStatus(
        new Date(now.getTime() - 30 * 24 * 3_600_000),
      ),
      repo.findFinishedEvents(),
      repo.findInProgressEvents(),
    ]);

    const countOf = (...statuses: string[]) =>
      stageRows
        .filter((row) => statuses.includes(row._id))
        .reduce((sum, row) => sum + row.count, 0);
    const byStage = {
      waiting: countOf("draft", "upcoming"),
      evaluating: countOf("in_progress"),
      finished: countOf("closed", "completed"),
    };

    const finishedIds = finishedEvents.map((event) => event._id);
    const publishedIds = finishedEvents
      .filter((event) => event.resultsPublishedAt)
      .map((event) => event._id);
    const [finishedStats, awardedEventIds, live] = await Promise.all([
      repo.getFinishedEvaluationStats(finishedIds),
      repo.findEventIdsWithAwards(publishedIds),
      this.getLivePendingProjects(liveEvents),
    ]);
    const awardsByEvent = await Promise.all(
      awardedEventIds.map((id) =>
        resolveOwnerAwards({ type: "event", id: String(id) }, false),
      ),
    );
    const awarded = new Set(
      awardsByEvent.flatMap(({ items }) =>
        items.flatMap((award) => award.winners.map((winner) => winner.projectId)),
      ),
    ).size;

    return {
      total: byStage.waiting + byStage.evaluating + byStage.finished,
      createdLast30Days: stageRows.reduce((sum, row) => sum + row.recent, 0),
      byStage,
      awarded,
      avgEvaluationsPerProject:
        byStage.finished > 0
          ? Math.round((finishedStats.completed / byStage.finished) * 10) / 10
          : null,
      noShow: finishedStats.noShowProjects,
      live,
    };
  },

  /** Nos eventos em andamento: projetos com avaliações e nenhuma iniciada. `null` sem evento em andamento. */
  async getLivePendingProjects(
    events: Awaited<ReturnType<typeof repo.findInProgressEvents>>,
  ) {
    if (events.length === 0) return null;
    const rows = await repo.aggregateProjectStatusByEvent(
      events.map((event) => event._id as Types.ObjectId),
    );

    const rowsByEvent = new Map<
      string,
      { projectId: string; status: string; count: number }[]
    >();
    for (const row of rows) {
      const key = String(row._id.eventId);
      const list = rowsByEvent.get(key) ?? [];
      list.push({
        projectId: String(row._id.projectId),
        status: row._id.status,
        count: row.count,
      });
      rowsByEvent.set(key, list);
    }

    const byEvent = events.map((event) => ({
      eventId: String(event._id),
      eventName: event.name,
      slug: event.slug,
      ...countPendingProjects(rowsByEvent.get(String(event._id)) ?? []),
    }));

    const pending = byEvent.reduce((sum, event) => sum + event.pending, 0);
    return {
      events: events.length,
      pending,
      total: byEvent.reduce((sum, event) => sum + event.pending + event.evaluated, 0),
      byEvent: byEvent
        .filter((event) => event.pending > 0)
        .sort((a, b) => b.pending - a.pending)
        .slice(0, PENDING_TOP_EVENTS),
    };
  },

  async getEventsAttention(now = new Date()) {
    const candidates = await repo.findAttentionCandidates(
      now,
      new Date(now.getTime() - RESULTS_PENDING_AFTER_MS),
    );
    if (candidates.length === 0) return [];

    const live = candidates.filter((event) => event.status === "in_progress");
    const [progressMap, overdueCounts] = await Promise.all([
      countEvaluationProgressByEventIds(
        live.map((event) => event._id as Types.ObjectId),
      ),
      Promise.all(
        live.map((event) =>
          loadLiveDashboard(String(event._id)).then(
            (stats) => stats.overdueCount,
          ),
        ),
      ),
    ]);
    const overdueMap = new Map(
      live.map((event, i) => [String(event._id), overdueCounts[i]]),
    );

    const flagged: {
      doc: (typeof candidates)[number];
      alertType: AttentionType;
      endAt: Date | null;
      overdueCount: number;
    }[] = [];
    for (const doc of candidates) {
      const id = String(doc._id);
      const endAt = toDate(doc.extendedEndAt) ?? toDate(doc.effectiveEndAt);
      const overdueCount = overdueMap.get(id) ?? 0;
      const alertType = classifyEventAttention(
        {
          status: doc.status ?? "",
          isPublished: !!doc.isPublished,
          startAt: toDate(doc.actualStartAt) ?? toDate(doc.effectiveStartAt),
          endAt,
          closedAt: toDate(doc.actualEndAt),
          // Campo do ciclo de vida que não está no tipo do documento (só no schema).
          resultsPublishedAt: toDate(
            (doc as { resultsPublishedAt?: Date | null }).resultsPublishedAt,
          ),
          progress: progressMap.get(id) ?? { completed: 0, total: 0 },
          overdueCount,
        },
        now,
      );
      if (alertType) flagged.push({ doc, alertType, endAt, overdueCount });
    }

    const top = flagged.sort(compareAttention).slice(0, ATTENTION_LIMIT);
    const items = await mapToAdminEventItems(top.map((entry) => entry.doc));
    return items.map((item, i) => ({
      ...item,
      alertType: top[i].alertType,
      overdueCount: top[i].overdueCount,
    }));
  },

  async getReportsOverview() {
    const rows = await repo.aggregateReportsByType();
    const byType = new Map(rows.map((row) => [row._id, row]));
    const counts = REPORT_TYPES.map((type) => ({
      type,
      count: byType.get(type)?.count ?? 0,
      exportedCount: byType.get(type)?.exportedCount ?? 0,
      lastGeneratedAt: byType.get(type)?.lastGeneratedAt?.toISOString() ?? null,
    }));
    return {
      total: counts.reduce((sum, row) => sum + row.count, 0),
      totalExported: counts.reduce((sum, row) => sum + row.exportedCount, 0),
      counts,
    };
  },
};
