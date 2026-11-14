import { Types } from "mongoose";
import { REPORT_TYPES } from "@app-types/models/report.model.types";
import { loadLiveDashboard } from "@domains/events/services/eventLiveDashboard.service";
import { countEvaluationProgressByEventIds } from "@domains/evaluations/repositories/evaluations.repository";
import * as repo from "../repositories/adminDashboard.repository";
import { mapToAdminEventItems } from "../helpers/adminEvent.helpers";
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
} from "../helpers/adminDashboard.helpers";

const ATTENTION_LIMIT = 20;
const PENDING_TOP_EVENTS = 5;
const FORMS_SPARK_DAYS = 7;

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
    if (range.unit === "month" && range.from.getUTCMonth() === 0 && range.from.getUTCDate() === 1) {
        while (starts.length < 12) {
            const last = starts[starts.length - 1];
            starts.push(new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1, 1)));
        }
    }
    return starts;
};

const fillBuckets = <T extends object>(
    range: DashboardRange,
    rows: (T & { _id: Date })[],
    empty: T,
): (T & { start: string })[] => {
    const byStart = new Map(rows.map(({ _id, ...rest }) => [new Date(_id).getTime(), rest as unknown as T]));
    return bucketStarts(range).map((start) => ({ ...(byStart.get(start.getTime()) ?? empty), start: start.toISOString() }));
};

const toDate = (value: unknown): Date | null => (value ? new Date(value as string | Date) : null);

export const adminDashboardService = {
    getStats: (now = new Date()) => repo.getDashboardCounts(now),

    async getEvaluationsTimeline(period: DashboardPeriod, now = new Date()) {
        const range = resolveDashboardRange(period, now);
        const rows = await repo.aggregateSubmissionBuckets(range);
        const buckets = fillBuckets(range, rows, { count: 0 });
        return { period, unit: range.unit, buckets, total: rows.reduce((sum, row) => sum + row.count, 0) };
    },

    async getUserActivity(period: DashboardPeriod, now = new Date()) {
        const range = resolveDashboardRange(period, now);
        const { buckets, totals } = await repo.aggregateUsage(range);
        return {
            period,
            unit: range.unit,
            buckets: fillBuckets(range, buckets, { logins: 0, activeUsers: 0, formsEdited: 0 }),
            totals,
        };
    },

    async getFormsActivity(now = new Date()) {
        const events = await repo.findInProgressEvents();
        const range = resolveDashboardRange("last7days", now);
        const activity = await repo.getFormsActivity(
            events.map((event) => event._id as Types.ObjectId),
            range.from,
        );
        const daily = fillBuckets(range, activity.daily, { count: 0 }).slice(-FORMS_SPARK_DAYS);
        return {
            activeEventForms: activity.activeEventForms,
            activeIndividualForms: activity.activeIndividualForms,
            totalResponses: daily.reduce((sum, day) => sum + day.count, 0),
            responseRate: percent(activity.progress.completed, activity.progress.total),
            daily: daily.map((day) => ({ date: day.start, responses: day.count })),
        };
    },

    async getPendingProjects() {
        const events = await repo.findInProgressEvents();
        const rows = await repo.aggregateProjectStatusByEvent(events.map((event) => event._id as Types.ObjectId));

        const rowsByEvent = new Map<string, { projectId: string; status: string; count: number }[]>();
        for (const row of rows) {
            const key = String(row._id.eventId);
            const list = rowsByEvent.get(key) ?? [];
            list.push({ projectId: String(row._id.projectId), status: row._id.status, count: row.count });
            rowsByEvent.set(key, list);
        }

        const byEvent = events
            .map((event) => ({
                eventId: String(event._id),
                eventName: event.name,
                slug: event.slug,
                ...countPendingProjects(rowsByEvent.get(String(event._id)) ?? []),
            }))
            .filter((event) => event.evaluated + event.pending > 0);

        const totalPending = byEvent.reduce((sum, event) => sum + event.pending, 0);
        const totalProjects = byEvent.reduce((sum, event) => sum + event.pending + event.evaluated, 0);
        return {
            totalPending,
            totalProjects,
            pendingRate: percent(totalPending, totalProjects),
            byEvent: byEvent
                .filter((event) => event.pending > 0)
                .sort((a, b) => b.pending - a.pending)
                .slice(0, PENDING_TOP_EVENTS),
        };
    },

    async getEventsAttention(now = new Date()) {
        const candidates = await repo.findAttentionCandidates(now, new Date(now.getTime() - RESULTS_PENDING_AFTER_MS));
        if (candidates.length === 0) return [];

        const live = candidates.filter((event) => event.status === "in_progress");
        const [progressMap, overdueCounts] = await Promise.all([
            countEvaluationProgressByEventIds(live.map((event) => event._id as Types.ObjectId)),
            Promise.all(live.map((event) => loadLiveDashboard(String(event._id)).then((stats) => stats.overdueCount))),
        ]);
        const overdueMap = new Map(live.map((event, i) => [String(event._id), overdueCounts[i]]));

        const flagged: { doc: (typeof candidates)[number]; alertType: AttentionType; endAt: Date | null; overdueCount: number }[] = [];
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
                    resultsPublishedAt: toDate((doc as { resultsPublishedAt?: Date | null }).resultsPublishedAt),
                    progress: progressMap.get(id) ?? { completed: 0, total: 0 },
                    overdueCount,
                },
                now,
            );
            if (alertType) flagged.push({ doc, alertType, endAt, overdueCount });
        }

        const top = flagged.sort(compareAttention).slice(0, ATTENTION_LIMIT);
        const items = await mapToAdminEventItems(top.map((entry) => entry.doc));
        return items.map((item, i) => ({ ...item, alertType: top[i].alertType, overdueCount: top[i].overdueCount }));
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

