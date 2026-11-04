import { Types } from "mongoose";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { canViewAllLiveEvaluations } from "@domains/events/helpers/eventLive.helper";
import { toDate } from "@domains/events/helpers/eventLifecyclePlan.helper";
import { EvaluationOverviewRepository } from "../repositories/evaluationOverview.repository";
import { resolveEventEndIso } from "../utils/evaluationListItem.helper";
import {
  BannerEventInput,
  OverviewEvaluationRow,
  OverviewEventInfo,
  buildBannerItem,
  computeActivity,
  computeAverageScoreKpi,
  computeCompletionRateKpi,
  computeEventBars,
  computeScoreBuckets,
  countAtRisk,
  countOverdue,
  deriveOverviewInsights,
  resolveBannerPhase,
  resolvePeriodRange,
  sortBannerItems,
} from "../utils/overview/evaluationOverview.helper";
import {
  EvaluationOverviewBannerResponse,
  EvaluationOverviewChartResponse,
  EvaluationOverviewQuery,
  EvaluationOverviewStatsResponse,
  OverviewAggregateScope,
} from "../dtos/evaluationOverview.dto";

/**
 * Visão geral das avaliações: agregado dos eventos em que o usuário é membro. Quem vê todos os avaliadores do evento
 * (`canViewAllLiveEvaluations`) entra com o evento inteiro; os demais só com as próprias avaliações — a mesma regra do
 * live, para o agregado nunca expor andamento/nota de outro avaliador a quem não gerencia o evento.
 */

interface OverviewEventContext {
  info: OverviewEventInfo;
  slug: string;
  imageUrl: string | null;
  startsAt: Date | null;
  endedAt: Date | null;
}

interface OverviewContext {
  events: OverviewEventContext[];
  rows: OverviewEvaluationRow[];
  rowsByEvent: Map<string, OverviewEvaluationRow[]>;
  scope: OverviewAggregateScope;
}

/** Só `uid`/`role`/`isOrganizer` e `settings.roles` importam para `checkEventPermission`. */
const toPermissionEvent = (doc: any): AcademicEvent => {
  const organizerIds = new Set<string>((doc.organizerIds ?? []).map((id: unknown) => String(id)));
  const members = (doc.memberIds ?? []).map((member: any) => ({
    id: String(member._id),
    uid: member.uid ?? "",
    role: member.role ?? "",
    isOrganizer: organizerIds.has(String(member._id)),
  }));
  return { members, settings: doc.settings } as unknown as AcademicEvent;
};

const resolveScope = (events: OverviewEventContext[]): OverviewAggregateScope => {
  if (events.length === 0) return "mine";
  const all = events.filter((event) => event.info.scope === "all").length;
  return all === events.length ? "all" : all === 0 ? "mine" : "mixed";
};

const loadContext = async (uid: string): Promise<OverviewContext> => {
  const empty: OverviewContext = { events: [], rows: [], rowsByEvent: new Map(), scope: "mine" };
  const userId = await resolveUserObjectId(uid);
  if (!userId) return empty;

  const docs = await EvaluationOverviewRepository.findOverviewMemberEvents(userId);
  const events: OverviewEventContext[] = docs.map((doc: any) => {
    const endsAt = toDate(resolveEventEndIso(doc));
    return {
      info: {
        id: String(doc._id),
        name: doc.name,
        status: doc.status,
        endsAt,
        scope: canViewAllLiveEvaluations(toPermissionEvent(doc), uid) ? "all" : "mine",
      },
      slug: doc.slug,
      imageUrl: doc.image?.url ?? null,
      startsAt: toDate(doc.actualStartAt) ?? toDate(doc.effectiveStartAt),
      endedAt: toDate(doc.actualEndAt) ?? endsAt,
    };
  });
  if (events.length === 0) return empty;

  const idsByScope = (scope: "all" | "mine") =>
    events.filter((event) => event.info.scope === scope).map((event) => new Types.ObjectId(event.info.id));
  const rawRows = await EvaluationOverviewRepository.findOverviewEvaluationRows({
    allEventIds: idsByScope("all"),
    ownEventIds: idsByScope("mine"),
    userId,
  });

  const rows: OverviewEvaluationRow[] = rawRows.map((row: any) => ({
    eventId: String(row.eventId),
    evaluatorId: String(row.evaluatorId),
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.status === "completed" ? (row.submittedAt ?? row.updatedAt) : row.updatedAt,
    finalPercentage: typeof row.finalPercentage === "number" ? row.finalPercentage : null,
  }));
  const rowsByEvent = new Map<string, OverviewEvaluationRow[]>();
  for (const row of rows) {
    const list = rowsByEvent.get(row.eventId);
    if (list) list.push(row);
    else rowsByEvent.set(row.eventId, [row]);
  }

  return { events, rows, rowsByEvent, scope: resolveScope(events) };
};

/** Sinais "de agora" (não dependem do período): prazo curto, atrasadas, outliers e cobertura de avaliadores. */
const loadLiveSignals = async (ctx: OverviewContext, now: Date) => {
  let atRisk = 0;
  let overdue = 0;
  for (const { info } of ctx.events) {
    const rows = ctx.rowsByEvent.get(info.id) ?? [];
    atRisk += countAtRisk(info, rows, now);
    overdue += countOverdue(info, rows, now);
  }

  // Outlier e cobertura são visões de gestão: só dos eventos que o usuário gerencia.
  const managed = ctx.events.filter((event) => event.info.scope === "all");
  const toIds = (statuses: string[]) =>
    managed.filter((event) => statuses.includes(event.info.status)).map((event) => new Types.ObjectId(event.info.id));
  const [outlierRows, coverageRows] = await Promise.all([
    EvaluationOverviewRepository.aggregateOutlierCounts(toIds(["in_progress"])),
    EvaluationOverviewRepository.aggregateAssignmentCoverage(toIds(["upcoming", "in_progress"])),
  ]);

  const assignmentsTotal = coverageRows.reduce((sum, row) => sum + row.total, 0);
  const assignmentsWithoutEvaluator = coverageRows.reduce((sum, row) => sum + row.withoutEvaluator, 0);

  return {
    atRisk,
    overdue,
    outliers: outlierRows.reduce((sum, row) => sum + row.count, 0),
    assignmentsWithoutEvaluator,
    coverage:
      managed.length > 0 && assignmentsTotal > 0
        ? {
            pct: Math.round(((assignmentsTotal - assignmentsWithoutEvaluator) / assignmentsTotal) * 100),
            assignmentsTotal,
            assignmentsWithoutEvaluator,
          }
        : null,
  };
};

const earliestCreatedAt = (rows: OverviewEvaluationRow[]): Date | null =>
  rows.reduce<Date | null>((min, row) => (min === null || row.createdAt < min ? row.createdAt : min), null);

/** `GET /evaluations/overview/banner` — um item por evento em andamento, recém-encerrado (≤ 3 dias) ou prestes a começar (≤ 3 dias). */
export const getEvaluationsOverviewBanner = async (uid: string, now = new Date()): Promise<EvaluationOverviewBannerResponse> => {
  const ctx = await loadContext(uid);

  const items = ctx.events.flatMap((event) => {
    const phase = resolveBannerPhase({ status: event.info.status, startsAt: event.startsAt, endedAt: event.endedAt }, now);
    if (!phase) return [];
    const rows = ctx.rowsByEvent.get(event.info.id) ?? [];
    // Evento fora de andamento só interessa a quem tem o que acompanhar nele.
    if (rows.length === 0 && phase !== "in_progress") return [];
    const input: BannerEventInput = { event: event.info, slug: event.slug, imageUrl: event.imageUrl, startsAt: event.startsAt, phase };
    return [buildBannerItem(input, rows, now)];
  });

  return { items: sortBannerItems(items), generatedAt: now.toISOString() };
};

/** `GET /evaluations/overview/stats?period` — os 4 KPIs do "Visão geral". */
export const getEvaluationsOverviewStats = async (
  uid: string,
  query: EvaluationOverviewQuery,
  now = new Date(),
): Promise<EvaluationOverviewStatsResponse> => {
  const ctx = await loadContext(uid);
  const range = resolvePeriodRange(query.period, now, earliestCreatedAt(ctx.rows));
  const signals = await loadLiveSignals(ctx, now);

  return {
    period: query.period,
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    scope: ctx.scope,
    completionRate: computeCompletionRateKpi(ctx.rows, range),
    averageScore: computeAverageScoreKpi(ctx.rows, range),
    attention: {
      total: signals.atRisk + signals.overdue + signals.outliers,
      atRisk: signals.atRisk,
      overdue: signals.overdue,
      outliers: signals.outliers,
    },
    coverage: signals.coverage,
    generatedAt: now.toISOString(),
  };
};

/** `GET /evaluations/overview/chart?period` — séries das 3 abas (atividade, por evento, notas) e os insights. */
export const getEvaluationsOverviewChart = async (
  uid: string,
  query: EvaluationOverviewQuery,
  now = new Date(),
): Promise<EvaluationOverviewChartResponse> => {
  const ctx = await loadContext(uid);
  const range = resolvePeriodRange(query.period, now, earliestCreatedAt(ctx.rows));
  const signals = await loadLiveSignals(ctx, now);
  const events = ctx.events.map((event) => event.info);

  const scoreKpi = computeAverageScoreKpi(ctx.rows, range);

  return {
    period: query.period,
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    scope: ctx.scope,
    granularity: range.granularity,
    activity: computeActivity(ctx.rows, range),
    byEvent: computeEventBars(ctx.rows, events, range),
    scores: { average: scoreKpi.value, buckets: computeScoreBuckets(ctx.rows, range) },
    insights: deriveOverviewInsights({
      atRisk: signals.atRisk,
      overdue: signals.overdue,
      assignmentsWithoutEvaluator: signals.assignmentsWithoutEvaluator,
      rows: ctx.rows,
      events,
      range,
    }),
    generatedAt: now.toISOString(),
  };
};
