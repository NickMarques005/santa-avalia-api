import { AcademicEvent, EventMember } from "@app-types/features/event/event.types";
import { EventSettings } from "@app-types/features/event/event.settings.types";
import { EventPeriod, SlotMeta } from "@app-types/features/period/period.types";
import { EventSession } from "@app-types/features/eventSession/eventSession.types";
import { EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";
import { SessionWindow, deriveEvaluationStatus, evaluateAvailability } from "@domains/evaluations/utils/evaluationAvailability.helper";
import { checkEventPermission } from "./checkEventPermission.helper";
import { countSlotsLeft } from "@domains/evaluations/utils/openAssignmentClaim.helper";
import {
  EventLiveDashboardStats,
  EventLiveMember,
  EventLiveOccurrence,
  EventLivePermissions,
  EventLiveSettings,
  EventLiveUserStats,
} from "../dtos/eventLive.dto";

export const LIVE_MEMBERS_PREVIEW_LIMIT = 8;

/**
 * Quem vê o andamento de TODOS os avaliadores: organizador e quem gerencia avaliações/recursos. Os demais membros só
 * enxergam as próprias avaliações — a lista de avaliadores e o status de cada um é informação de gestão (e, com
 * `evaluation.anonymous`, nem o autor do projeto deve saber quem avalia). Regra única das listagens do live
 * (`resolveLiveEvaluationScope`), dos alertas e do `canViewAlerts`.
 */
export const canViewAllLiveEvaluations = (event: AcademicEvent, uid: string): boolean =>
  checkEventPermission(event, uid, "canManageEvaluations") || checkEventPermission(event, uid, "canManageResources");

/** Permissões do usuário no live — a regra única continua em `checkEventPermission` (organizador passa em tudo). */
export const buildLivePermissions = (event: AcademicEvent, uid: string): EventLivePermissions => {
  const member = event.members?.find((m) => m.uid === uid);
  const can = (permission: Parameters<typeof checkEventPermission>[2]) => checkEventPermission(event, uid, permission);
  return {
    isOrganizer: member?.isOrganizer === true,
    isUserMember: Boolean(member),
    canManageSettings: can("canManageSettings"),
    canManageResources: can("canManageResources"),
    canGrade: can("canGrade"),
    canExportData: can("canExportData"),
    canGenerateReports: can("canGenerateReports"),
    canManageLifecycle: can("canPublish"),
    canViewAlerts: canViewAllLiveEvaluations(event, uid),
    canViewResults: can("canManageEvaluations"),
    canManageEvaluations: can("canManageEvaluations"),
    canEditEvent: can("canEditEvent"),
    canManageSessions: can("canManageSessions"),
  };
};

export interface EvaluationStatusByProjectRow {
  projectId: string;
  status: EvaluationStatus;
  count: number;
}

/**
 * Quantas avaliações NÃO iniciadas (gravadas scheduled/available) estão atrasadas AGORA: a sessão do vínculo já
 * terminou e o vínculo é restrito ao período. `windows` = restrição + janela por vínculo (`loadAvailabilityContext`).
 */
export const countOverdueEvaluations = (
  rows: { formAssignmentId: string; status: EvaluationStatus; count: number }[],
  windows: Map<string, { restricted: boolean; window: SessionWindow | null }>,
  now: Date,
): number =>
  rows.reduce((total, row) => {
    const entry = windows.get(row.formAssignmentId);
    if (!entry) return total;
    const status = deriveEvaluationStatus(row.status, evaluateAvailability(entry.restricted, entry.window, now));
    return status === "overdue" ? total + row.count : total;
  }, 0);

/**
 * Vínculo ainda sem nenhuma avaliação: aberto sem ninguém que pegou a vaga ("open") ou designado sem avaliador
 * ("unassigned"). Cada um vale 1 avaliação prevista e pendente — no modo aberto a avaliação só nasce quando alguém
 * pega a vaga, mas o projeto continua esperando ser avaliado.
 */
export interface AwaitingAssignmentRow {
  projectId: string;
  kind: "open" | "unassigned";
}

/** Vínculos de projetos ativos do evento sem nenhuma avaliação (não descartada). Aberto com vagas encerradas não aguarda ninguém. */
export const findAwaitingAssignments = (
  assignments: {
    _id: unknown;
    projectId: unknown;
    accessMode?: string | null;
    gradedEvaluators?: unknown[] | null;
    openClosedAt?: Date | string | null;
  }[],
  activeProjectIds: Set<string>,
  assignmentIdsWithEvaluations: Set<string>,
): AwaitingAssignmentRow[] =>
  assignments.flatMap((a): AwaitingAssignmentRow[] => {
    const projectId = String(a.projectId);
    if (!activeProjectIds.has(projectId) || assignmentIdsWithEvaluations.has(String(a._id))) return [];
    if (a.accessMode === "open") return a.openClosedAt ? [] : [{ projectId, kind: "open" as const }];
    return (a.gradedEvaluators?.length ?? 0) === 0 ? [{ projectId, kind: "unassigned" as const }] : [];
  });

type OpenAssignmentLike = {
  _id: unknown;
  projectId: unknown;
  accessMode?: string | null;
  gradedEvaluators?: unknown[] | null;
  openEvaluatorsLimit?: number | null;
  openClosedAt?: Date | string | null;
};

/** Vínculo aberto ainda aceitando avaliador novo — `closable` = já tem avaliação concluída e pode ter as vagas encerradas. */
export interface AcceptingOpenAssignmentRow {
  projectId: string;
  closable: boolean;
}

/** Vínculo aberto que ainda recebe gente nova: vagas não encerradas e sem lotar. */
export const isOpenAssignmentAccepting = (
  assignment: Pick<OpenAssignmentLike, "accessMode" | "gradedEvaluators" | "openEvaluatorsLimit" | "openClosedAt">,
): boolean =>
  assignment.accessMode === "open" &&
  !assignment.openClosedAt &&
  countSlotsLeft(assignment.openEvaluatorsLimit, assignment.gradedEvaluators?.length ?? 0) > 0;

/**
 * Vínculos abertos (projetos ativos) que já têm avaliação mas seguem aceitando avaliador novo. Sem nenhuma avaliação o
 * vínculo é "aguardando" (`findAwaitingAssignments`), não entra aqui.
 */
export const findAcceptingOpenAssignments = (
  assignments: OpenAssignmentLike[],
  activeProjectIds: Set<string>,
  assignmentIdsWithEvaluations: Set<string>,
  assignmentIdsWithCompleted: Set<string>,
): AcceptingOpenAssignmentRow[] =>
  assignments.flatMap((a) => {
    const id = String(a._id);
    const projectId = String(a.projectId);
    if (!activeProjectIds.has(projectId) || !assignmentIdsWithEvaluations.has(id) || !isOpenAssignmentAccepting(a)) return [];
    return [{ projectId, closable: assignmentIdsWithCompleted.has(id) }];
  });

/**
 * "Todas as avaliações do evento foram concluídas" de verdade: nada por fazer (não iniciada, atrasada, em andamento),
 * nenhum vínculo aguardando avaliador, nenhum vínculo aberto ainda aceitando gente nova e ao menos uma concluída.
 */
export const isAllEvaluationWorkDone = (stats: EventLiveDashboardStats): boolean =>
  stats.completedCount > 0 &&
  stats.pendingCount + stats.overdueCount + stats.inProgressCount === 0 &&
  stats.openAwaitingCount + stats.unassignedAssignmentCount + stats.openAcceptingCount === 0;

const OPEN_WORK_STATUSES: EvaluationStatus[] = ["scheduled", "available", "in_progress"];

/**
 * Contadores do painel. Mesma semântica do `computeLiveDashboardStats` do front: pending = scheduled+available,
 * inProgress = in_progress. Vínculo aguardando (`awaiting`) entra no total como 1 avaliação prevista. Projeto
 * "avaliado" = nada pendente e ao menos uma nota; no_show/not_evaluated são resolvidas (não pendentes), mas sem
 * nota — projeto só com ausências fica de fora.
 */
export const computeLiveDashboard = (
  rows: EvaluationStatusByProjectRow[],
  evaluatorCount: number,
  overdueCount = 0,
  awaiting: AwaitingAssignmentRow[] = [],
  accepting: AcceptingOpenAssignmentRow[] = [],
): EventLiveDashboardStats => {
  const byStatus = (...statuses: EvaluationStatus[]) =>
    rows.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + row.count, 0);

  const gradedProjects = new Set<string>();
  const pendingProjects = new Set(awaiting.map((a) => a.projectId));
  for (const row of rows) {
    if (row.count <= 0) continue;
    if (row.status === "completed") gradedProjects.add(row.projectId);
    if (OPEN_WORK_STATUSES.includes(row.status)) pendingProjects.add(row.projectId);
  }

  return {
    totalScheduledEvaluations: rows.reduce((sum, row) => sum + row.count, 0) + awaiting.length,
    openAwaitingCount: awaiting.filter((a) => a.kind === "open").length,
    unassignedAssignmentCount: awaiting.filter((a) => a.kind === "unassigned").length,
    openAcceptingCount: accepting.length,
    openClosableCount: accepting.filter((a) => a.closable).length,
    pendingProjectCount: pendingProjects.size,
    completedCount: byStatus("completed"),
    // As atrasadas são um subconjunto das não iniciadas (gravadas scheduled/available): saem de "pendentes".
    pendingCount: Math.max(0, byStatus("scheduled", "available") - overdueCount),
    overdueCount,
    inProgressCount: byStatus("in_progress"),
    notEvaluatedCount: byStatus("not_evaluated"),
    noShowCount: byStatus("no_show"),
    evaluatedProjectCount: [...gradedProjects].filter((id) => !pendingProjects.has(id)).length,
    evaluatorCount,
  };
};

/** `rows` = avaliações CONCLUÍDAS do usuário agrupadas por projeto. */
export const computeLiveUserStats = (rows: { projectId: string; count: number }[]): EventLiveUserStats => ({
  evaluationsCompletedByUser: rows.reduce((sum, row) => sum + row.count, 0),
  projectsEvaluatedByUser: rows.filter((row) => row.count > 0).length,
});

const compactMember = (member: Pick<EventMember, "id" | "name" | "avatar">): EventLiveMember => ({
  id: member.id,
  name: member.name,
  avatar: member.avatar ?? null,
});

/** Prévia dos membros para o AvatarGroup — organizadores primeiro, depois a ordem natural. */
export const previewLiveMembers = (members: EventMember[] | undefined, limit = LIVE_MEMBERS_PREVIEW_LIMIT): EventLiveMember[] =>
  [...(members ?? [])]
    .sort((a, b) => Number(b.isOrganizer === true) - Number(a.isOrganizer === true))
    .slice(0, limit)
    .map(compactMember);

export { compactMember as toLiveMember };

/**
 * Sessão → "ocorrência" do live. O override da própria sessão (título/descrição/local/virtual) vale sobre o `meta`
 * do slot que a originou; sem nenhum dos dois, `meta` é `null`. `timezone` cai no do período.
 */
export const toLiveOccurrence = (session: EventSession, period?: EventPeriod | null): EventLiveOccurrence => {
  const slot = period?.slots?.find((candidate) => candidate.id === session.slotId);
  const meta: SlotMeta = {
    title: session.title ?? slot?.meta?.title ?? undefined,
    description: session.description ?? slot?.meta?.description ?? undefined,
    location: session.location ?? slot?.meta?.location ?? undefined,
    isVirtual: session.isVirtual ?? slot?.meta?.isVirtual ?? undefined,
  };
  const entries = Object.entries(meta).filter(([, value]) => value !== undefined);
  const timezone = session.timezone ?? slot?.timezone ?? period?.timezone ?? undefined;

  return {
    id: session.id,
    eventId: session.eventId,
    slotId: session.slotId ?? null,
    startsAt: session.startsAt,
    endsAt: session.endsAt,
    ...(timezone ? { timezone } : {}),
    status: "scheduled",
    meta: entries.length > 0 ? (Object.fromEntries(entries) as SlotMeta) : null,
  };
};

/** Sessões órfãs saem do calendário; ordem por início. */
export const toLiveOccurrences = (sessions: EventSession[], period?: EventPeriod | null): EventLiveOccurrence[] =>
  sessions
    .filter((session) => !session.orphaned)
    .map((session) => toLiveOccurrence(session, period))
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));

export const pickLiveSettings = (settings?: EventSettings): EventLiveSettings => ({
  ...(settings?.evaluation ? { evaluation: settings.evaluation } : {}),
  ...(settings?.notifications ? { notifications: settings.notifications } : {}),
  ...(settings?.submissions ? { submissions: settings.submissions } : {}),
  ...(settings?.collaboration ? { collaboration: settings.collaboration } : {}),
  ...(settings?.reports ? { reports: settings.reports } : {}),
});
