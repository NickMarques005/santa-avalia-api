import { Types } from "mongoose";
import * as userRepo from "@domains/users/repositories/user.repository";
import { checkEventPermission, toPermissionEvent } from "@domains/events/helpers/checkEventPermission.helper";
import { EVALUATION_NO_GRADE_STATUSES } from "@domains/evaluations/models/evaluation.model.types";
import { countFormFields } from "@domains/forms/helpers/mapFormSortToDatabase";
import { NotFoundError } from "@utils/errors";
import type {
  HomeActiveEvaluation,
  HomeActiveEvaluations,
  HomeEventAverage,
  HomeInsightEvent,
  HomeInsightsOverview,
  HomeRecentlyEditedEvent,
  HomeSubmissionPeriod,
} from "../dtos/homeInsights.dto";
import { aggregateEvaluationsForInsightsOverview, aggregateEvaluationsForInsightsOverview2, aggregateProjectResultsForEventAverages, aggregateProjectsForEventAverages, aggregateProjectsForRecentlyEdited, countProjectsForInsightsOverview, findEvaluationsForActiveEvaluations, findEvaluationsForActiveEvaluations2, findEvaluationsForSubmissions, findEventsForManagedEvents, findFormsForActiveEvaluations, findProjectResultsForInsightsOverview, findProjectsForActiveEvaluations, findUsersForActiveEvaluations, findUsersForInsightsOverview } from "../repositories/homeInsights.repository";

/*
 * Insights da gestão no Home. "Gestão" = eventos em que o usuário é membro e tem `canManageEvaluations`
 * (organizador sempre tem) — mesma regra das telas de avaliações do evento. Inclusive para o admin: o Home é
 * pessoal; a visão do sistema inteiro é o Painel do Admin.
 * Os indicadores são globais: somam todos os eventos publicados que o usuário gerencia (sem seletor de evento).
 * Notas na escala 0–10 = percentual da consolidação (`ProjectResult.finalPercentage`) / 10, como o ranking.
 */

const DAY = 24 * 60 * 60 * 1000;
const RESULT_STATUSES = ["in_progress", "closed", "completed"];
const PENDING_STATUSES = ["scheduled", "available", "in_progress"];
const RANKING_LIMIT = 10;
const PERIOD_MS: Record<HomeSubmissionPeriod, number> = {
  last24h: DAY,
  last7days: 7 * DAY,
  last30days: 30 * DAY,
  semester: 182 * DAY,
  year: 365 * DAY,
};

const toScore10 = (percentage: number) => Math.round((percentage / 10) * 100) / 100;

/** Eventos (não excluídos/arquivados) em que o usuário gerencia avaliações. */
async function loadManagedEvents(uid: string) {
  const user = await userRepo.findUserByUid(uid);
  if (!user) throw new NotFoundError("Usuário não encontrado.");
  const docs = await findEventsForManagedEvents(user._id);
  return docs.filter((doc) => checkEventPermission(toPermissionEvent(doc), uid, "canManageEvaluations"));
}

/** Os eventos publicados que gerencio — o recorte "global" dos indicadores. */
async function loadManagedPublished(uid: string) {
  return (await loadManagedEvents(uid)).filter((e: any) => e.isPublished);
}

/** Eventos do comparativo de médias: publicados com resultado possível — em andamento primeiro, depois os encerrados mais recentes. */
export async function listInsightEventsService(uid: string): Promise<{ events: HomeInsightEvent[] }> {
  const managed = await loadManagedPublished(uid);
  const endOf = (e: any) => +new Date(e.actualEndAt ?? e.effectiveEndAt ?? 0);
  const events = managed
    .filter((e: any) => RESULT_STATUSES.includes(e.status))
    .sort(
      (a: any, b: any) =>
        Number(b.status === "in_progress") - Number(a.status === "in_progress") || endOf(b) - endOf(a),
    )
    .map((e: any) => ({ id: String(e._id), name: e.name, status: e.status, imageUrl: e.image?.url ?? null }));
  return { events };
}

/** Últimos eventos que gerencio, pela última edição (inclui rascunhos: é atalho para voltar a editar). */
export async function listRecentlyEditedService(uid: string, limit = 6): Promise<HomeRecentlyEditedEvent[]> {
  const recent = (await loadManagedEvents(uid))
    .sort((a: any, b: any) => +new Date(b.updatedAt) - +new Date(a.updatedAt))
    .slice(0, limit);
  // O evento não guarda a lista de projetos: é o projeto que aponta para o evento (eventId)
  const counts = await aggregateProjectsForRecentlyEdited(recent.map((e) => e._id as Types.ObjectId));
  const countById = new Map(counts.map((c) => [String(c._id), c.count]));
  return recent.map((e: any) => ({
    eventId: String(e._id),
    eventName: e.name,
    status: e.status,
    lastEditedAt: new Date(e.updatedAt).toISOString(),
    projectCount: countById.get(String(e._id)) ?? 0,
    imageUrl: e.image?.url ?? null,
  }));
}

const EMPTY_OVERVIEW: HomeInsightsOverview = {
  scoreDistribution: {
    bucket_0_4: 0,
    bucket_5_6: 0,
    bucket_7_8: 0,
    bucket_9_10: 0,
    globalAverage: null,
    evaluatedProjectCount: 0,
    totalProjectCount: 0,
  },
  completion: { completed: 0, pending: 0, absent: 0 },
  evaluatorRanking: [],
};

/** Distribuição de notas, status das avaliações e ranking de avaliadores somando todos os eventos que gerencio. */
export async function getInsightsOverviewService(uid: string): Promise<HomeInsightsOverview> {
  const eventIds = (await loadManagedPublished(uid)).map((e) => e._id as Types.ObjectId);
  if (eventIds.length === 0) return EMPTY_OVERVIEW;
  const inEvents = { $in: eventIds };

  const [results, totalProjects, statusRows, evaluatorRows] = await Promise.all([
    findProjectResultsForInsightsOverview(inEvents),
    countProjectsForInsightsOverview(inEvents),
    aggregateEvaluationsForInsightsOverview(inEvents),
    // Ranking = quem mais concluiu avaliações (desempate: menos atribuídas, ou seja, maior aproveitamento).
    aggregateEvaluationsForInsightsOverview2(inEvents, RANKING_LIMIT),
  ]);

  const scores = results.map((r) => toScore10(r.finalPercentage as number));
  // Faixas da nota 0–10: [0,5) [5,7) [7,9) [9,10].
  const bucket = (min: number, max: number) => scores.filter((s) => s >= min && (max === 10 ? s <= max : s < max)).length;
  const average = scores.length ? Math.round((scores.reduce((sum, s) => sum + s, 0) / scores.length) * 10) / 10 : null;

  const countOf = (statuses: string[]) =>
    statusRows.filter((row: any) => statuses.includes(row._id)).reduce((sum: number, row: any) => sum + row.count, 0);

  const users = await findUsersForInsightsOverview(evaluatorRows);
  const userById = new Map(users.map((u) => [String(u._id), u]));

  return {
    scoreDistribution: {
      bucket_0_4: bucket(0, 5),
      bucket_5_6: bucket(5, 7),
      bucket_7_8: bucket(7, 9),
      bucket_9_10: bucket(9, 10),
      globalAverage: average,
      evaluatedProjectCount: scores.length,
      totalProjectCount: Math.max(totalProjects, scores.length),
    },
    completion: {
      completed: countOf(["completed"]),
      pending: countOf(PENDING_STATUSES),
      absent: countOf(EVALUATION_NO_GRADE_STATUSES),
    },
    evaluatorRanking: evaluatorRows.map((row: any) => {
      const user = userById.get(String(row._id));
      return {
        id: String(row._id),
        name: user?.name ?? "Avaliador",
        avatar: user?.avatar || undefined,
        completedEvaluations: row.completed,
        totalAssigned: row.total,
        avgScore: row.avgPercentage == null ? 0 : toScore10(row.avgPercentage),
      };
    }),
  };
}

/** Envios (avaliações concluídas) no período em todos os eventos que gerencio — o front agrupa por hora/dia/mês. */
export async function listSubmissionsService(uid: string, period: HomeSubmissionPeriod) {
  const eventIds = (await loadManagedPublished(uid)).map((e) => e._id);
  if (eventIds.length === 0) return { period, records: [] };
  const rows = await findEvaluationsForSubmissions(eventIds, new Date(Date.now() - PERIOD_MS[period]));
  return {
    period,
    records: rows.map((r) => ({ id: String(r._id), submittedAt: new Date(r.submittedAt as Date).toISOString() })),
  };
}

/** Média (0–10) dos projetos por evento — só dos eventos que gerencio entre os pedidos. */
export async function listEventAveragesService(uid: string, eventIds: string[]): Promise<HomeEventAverage[]> {
  const managed = await loadManagedEvents(uid);
  const byId = new Map(managed.map((e: any) => [String(e._id), e]));
  const ids = eventIds.filter((id) => byId.has(id));
  if (ids.length === 0) return [];
  const oids = ids.map((id) => new Types.ObjectId(id));

  const [sums, projectCounts] = await Promise.all([
    aggregateProjectResultsForEventAverages(oids),
    aggregateProjectsForEventAverages(oids),
  ]);
  const sumById = new Map(sums.map((s: any) => [String(s._id), s]));
  const projectsById = new Map(projectCounts.map((p: any) => [String(p._id), p.count as number]));

  return ids.map((id) => {
    const event = byId.get(id);
    const agg = sumById.get(id);
    return {
      eventId: id,
      eventName: event.name,
      projectNormalizedScoreSum: agg ? agg.sum / 10 : 0,
      evaluatedProjectCount: agg?.count ?? 0,
      totalProjectCount: Math.max(projectsById.get(id) ?? 0, agg?.count ?? 0),
      updatedAt: new Date(event.updatedAt).toISOString(),
    };
  });
}

/**
 * Avaliações sendo preenchidas agora nos eventos que gerencio; quando não há nenhuma (o normal fora dos dias de
 * evento), cai para as últimas enviadas por qualquer avaliador desses eventos.
 */
export async function listActiveEvaluationsService(uid: string, limit = 10): Promise<HomeActiveEvaluations> {
  const managed = await loadManagedPublished(uid);
  if (managed.length === 0) return { mode: "active", items: [] };
  const eventById = new Map(managed.map((e: any) => [String(e._id), e]));
  const base = { discarded: { $ne: true } };
  const select = "eventId projectId formId evaluatorId external answers updatedAt submittedAt finalPercentage";

  const liveIds = managed.filter((e: any) => e.status === "in_progress").map((e) => e._id);
  const active = liveIds.length
    ? await findEvaluationsForActiveEvaluations(base, liveIds, select, limit)
    : [];

  const mode = active.length > 0 ? "active" : "recent";
  const rows =
    mode === "active"
      ? active
      : await findEvaluationsForActiveEvaluations2(base, managed, select, limit);
  if (rows.length === 0) return { mode, items: [] };

  const unique = (pick: (r: any) => unknown) => [...new Set(rows.map(pick).filter(Boolean).map(String))];
  const [projects, forms, users] = await Promise.all([
    findProjectsForActiveEvaluations(unique((r) => r.projectId)),
    findFormsForActiveEvaluations(unique((r) => r.formId)),
    findUsersForActiveEvaluations(unique((r) => r.evaluatorId)),
  ]);
  const projectById = new Map(projects.map((p: any) => [String(p._id), p]));
  const totalByForm = new Map(forms.map((f: any) => [String(f._id), countFormFields(f)]));
  const userById = new Map(users.map((u: any) => [String(u._id), u]));

  const items = rows.map((row: any): HomeActiveEvaluation => {
    const project = projectById.get(String(row.projectId));
    const user = row.evaluatorId ? userById.get(String(row.evaluatorId)) : null;
    const total = totalByForm.get(String(row.formId)) ?? 0;
    const filled = total > 0 ? Math.min((row.answers ?? []).length, total) : (row.answers ?? []).length;
    return {
      id: String(row._id),
      evaluatorName: user?.name ?? row.external?.name ?? "Avaliador",
      evaluatorAvatar: user?.avatar || undefined,
      eventId: String(row.eventId),
      eventName: eventById.get(String(row.eventId))?.name ?? "",
      projectId: String(row.projectId),
      projectName: project?.name ?? "Projeto",
      projectImage: project?.image?.url ?? undefined,
      lastActivityAt: new Date(mode === "recent" ? row.submittedAt ?? row.updatedAt : row.updatedAt).toISOString(),
      progressPct: mode === "recent" ? 100 : total > 0 ? Math.round((filled / total) * 100) : 0,
      criteriaFilled: filled,
      criteriaTotal: total,
      score: mode === "recent" && row.finalPercentage != null ? toScore10(row.finalPercentage) : null,
    };
  });
  return { mode, items };
}
