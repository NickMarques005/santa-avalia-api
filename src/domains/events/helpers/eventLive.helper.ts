import { AcademicEvent, EventMember } from "@app-types/features/event/event.types";
import { EventSettings } from "@app-types/features/event/event.settings.types";
import { EventPeriod, SlotMeta } from "@app-types/features/period/period.types";
import { EventSession } from "@app-types/features/eventSession/eventSession.types";
import { EvaluationStatus } from "@app-types/models/evaluation.model.types";
import { SessionWindow, deriveEvaluationStatus, evaluateAvailability } from "@domains/evaluations/utils/evaluationAvailability.helper";
import { checkEventPermission } from "./checkEventPermission.helper";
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
 * Contadores do painel. Mesma semântica do `computeLiveDashboardStats` do front: pending = scheduled+available,
 * inProgress = in_progress, e projeto "avaliado" = TODAS as avaliações dele concluídas (qualquer sessão).
 */
export const computeLiveDashboard = (
  rows: EvaluationStatusByProjectRow[],
  evaluatorCount: number,
  overdueCount = 0,
): EventLiveDashboardStats => {
  const byStatus = (...statuses: EvaluationStatus[]) =>
    rows.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + row.count, 0);

  const projects = new Map<string, boolean>(); // projectId -> todas concluídas até agora
  for (const row of rows) {
    if (row.count <= 0) continue;
    projects.set(row.projectId, (projects.get(row.projectId) ?? true) && row.status === "completed");
  }

  return {
    totalScheduledEvaluations: rows.reduce((sum, row) => sum + row.count, 0),
    completedCount: byStatus("completed"),
    // As atrasadas são um subconjunto das não iniciadas (gravadas scheduled/available): saem de "pendentes".
    pendingCount: Math.max(0, byStatus("scheduled", "available") - overdueCount),
    overdueCount,
    inProgressCount: byStatus("in_progress"),
    notEvaluatedCount: byStatus("not_evaluated"),
    noShowCount: byStatus("no_show"),
    evaluatedProjectCount: Array.from(projects.values()).filter(Boolean).length,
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
