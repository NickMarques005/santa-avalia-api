import { EvaluationStatus } from "@app-types/models/evaluation.model.types";
import { LiveEvaluationGroup } from "../dtos/eventLiveEvaluations.dto";
import {
  EvaluationsOverdueAlert,
  EvaluatorAbsentAlert,
  LifecycleErrorAlert,
  LiveAlert,
  LiveAlertKind,
  OpenAssignmentUnclaimedAlert,
  ScheduleOutsideWindowAlert,
  SessionWithoutEvaluatorAlert,
} from "../dtos/eventLiveAlerts.dto";

/** Quanto tempo sem conexão faz um avaliador com avaliação aberta virar alerta. Constante única (decisão do kickoff). */
export const LIVE_ABSENT_AFTER_MS = 10 * 60_000;
/** Sessão futura só vira aviso de "sem avaliador" quando está perto de começar. */
export const LIVE_UPCOMING_WINDOW_MS = 60 * 60_000;
const MAX_LISTED_ASSIGNMENTS = 10;

const MINUTE_MS = 60_000;
/** Pode ser iniciada/continuada pelo avaliador agora — é quem "deveria estar ali" numa sessão ativa. */
const ACTIVE_OPEN_STATUSES: EvaluationStatus[] = ["available", "in_progress"];
/** Ainda sem nota enviada — numa sessão que já acabou isto é atraso. */
const NOT_DONE_STATUSES: EvaluationStatus[] = ["scheduled", "available", "overdue", "in_progress"];

/** Avaliação concluída/encerrada: o horário marcado já não importa. */
const DONE_STATUSES: EvaluationStatus[] = ["completed", "not_evaluated", "no_show"];

const KIND_ORDER: LiveAlertKind[] = [
  "lifecycle_error",
  "session_without_evaluator",
  "open_assignment_unclaimed",
  "schedule_outside_window",
  "evaluator_absent",
  "evaluations_overdue",
];

export interface LiveAlertsInput {
  now: Date;
  eventStatus?: string | null;
  /** Grupos da visão COMPLETA (sem filtro de avaliador); o bucket "sem sessão" é ignorado. */
  groups: LiveEvaluationGroup[];
  /** `null` = presença indisponível (Redis fora): alertas de ausência são suprimidos. */
  presence: { onlineIds: Set<string>; lastSeenAt: Record<string, number> } | null;
  lastTransitionError?: { kind: "start" | "complete"; message: string; at: string; attempts?: number } | null;
  absentAfterMs?: number;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const titleOf = (title: string | null | undefined) => title ?? null;
const label = (title: string | null) => (title ? `"${title}"` : "uma sessão");

/**
 * Condições que pedem a atenção de quem gerencia o evento em andamento. Função pura sobre o que o serviço já leu:
 * a mesma entrada sempre dá os mesmos alertas, e cada um tem um `id` estável.
 */
export const deriveLiveAlerts = (input: LiveAlertsInput): LiveAlert[] => {
  const { now, groups, presence, lastTransitionError } = input;
  const absentAfterMs = input.absentAfterMs ?? LIVE_ABSENT_AFTER_MS;
  const nowMs = now.getTime();
  const alerts: LiveAlert[] = [];

  if (lastTransitionError) {
    const attempts = lastTransitionError.attempts ?? 1;
    const alert: LifecycleErrorAlert = {
      id: `lifecycle_error:${lastTransitionError.kind}`,
      kind: "lifecycle_error",
      severity: "critical",
      message: `Falha ao ${lastTransitionError.kind === "start" ? "iniciar" : "encerrar"} o evento automaticamente (${plural(attempts, "tentativa", "tentativas")}): ${lastTransitionError.message}`,
      data: { transition: lastTransitionError.kind, message: lastTransitionError.message, at: lastTransitionError.at, attempts },
    };
    alerts.push(alert);
  }

  // As demais condições só fazem sentido com o evento em andamento.
  if (input.eventStatus === "in_progress") {
    for (const group of groups) {
      if (group.isUnassigned) continue;
      const { occurrence } = group;
      const title = titleOf(occurrence.meta?.title);

      // 1) Sessão (em andamento ou prestes a começar) com vínculo sem nenhum avaliador.
      const startsInMs = Date.parse(occurrence.startsAt) - nowMs;
      const relevant = group.temporalState === "active" || (group.temporalState === "future" && startsInMs <= LIVE_UPCOMING_WINDOW_MS);
      if (relevant) {
        const live = group.temporalState === "active";
        // Vínculo restrito sem ninguém designado = ninguém PODE avaliar (falha de configuração). Vínculo aberto sem
        // ninguém = qualquer avaliador pode entrar, só ainda não entrou — é aviso e só faz sentido com a sessão em curso.
        const pickWithoutEvaluators = (mode: "restricted" | "open") =>
          group.projects.flatMap((project) =>
            project.formAssignments
              .filter((fa) => fa.formAssignment.gradedEvaluators.length === 0 && fa.formAssignment.accessMode === mode)
              .map((fa) => ({
                formAssignmentId: fa.formAssignment.id,
                projectId: project.projectId,
                projectName: project.projectName,
                formName: fa.formName,
              })),
          );
        const orphans = pickWithoutEvaluators("restricted");
        const unclaimed = live ? pickWithoutEvaluators("open") : [];

        if (unclaimed.length > 0) {
          const alert: OpenAssignmentUnclaimedAlert = {
            id: `open_assignment_unclaimed:${occurrence.id}`,
            kind: "open_assignment_unclaimed",
            severity: "warning",
            message: `${unclaimed.length === 1 ? "Existe 1 avaliação" : `Existem ${unclaimed.length} avaliações`} com acesso aberto${title ? ` em "${title}"` : ""} e nenhum avaliador começou ainda.`,
            data: {
              sessionId: occurrence.id,
              sessionTitle: title,
              startsAt: occurrence.startsAt,
              endsAt: occurrence.endsAt,
              live,
              total: unclaimed.length,
              formAssignments: unclaimed.slice(0, MAX_LISTED_ASSIGNMENTS),
            },
          };
          alerts.push(alert);
        }

        if (orphans.length > 0) {
          const alert: SessionWithoutEvaluatorAlert = {
            id: `session_without_evaluator:${occurrence.id}`,
            kind: "session_without_evaluator",
            severity: live ? "critical" : "warning",
            message: `${title ? `"${title}"` : "A sessão"} ${live ? "está em andamento" : "começa em breve"} com ${plural(orphans.length, "vínculo", "vínculos")} sem avaliador.`,
            data: {
              sessionId: occurrence.id,
              sessionTitle: title,
              startsAt: occurrence.startsAt,
              endsAt: occurrence.endsAt,
              live,
              total: orphans.length,
              formAssignments: orphans.slice(0, MAX_LISTED_ASSIGNMENTS),
            },
          };
          alerts.push(alert);
        }
      }

      // 1b) Sessão que ainda vale (em andamento ou futura) com horário de avaliador marcado fora da janela dela.
      if (group.temporalState !== "ended") {
        const startMs = Date.parse(occurrence.startsAt);
        const endMs = Date.parse(occurrence.endsAt);
        const outside = group.projects.flatMap((project) =>
          project.formAssignments
            .filter((fa) => fa.formAssignment.restrictedToSessionPeriod !== false)
            .flatMap((fa) =>
              fa.evaluators
                .filter((row) => {
                  if (!row.evaluator.scheduledAt || (row.evaluation && DONE_STATUSES.includes(row.evaluation.status))) return false;
                  const at = Date.parse(row.evaluator.scheduledAt);
                  return !Number.isNaN(at) && (at < startMs || at > endMs);
                })
                .map((row) => ({
                  formAssignmentId: fa.formAssignment.id,
                  projectId: project.projectId,
                  projectName: project.projectName,
                  formName: fa.formName,
                  evaluatorId: row.evaluator.userId,
                  evaluatorName: row.evaluator.name,
                  scheduledAt: row.evaluator.scheduledAt as string,
                })),
            ),
        );
        if (outside.length > 0) {
          const evaluators = new Set(outside.map((item) => item.evaluatorId)).size;
          const alert: ScheduleOutsideWindowAlert = {
            id: `schedule_outside_window:${occurrence.id}`,
            kind: "schedule_outside_window",
            severity: "warning",
            message: `${plural(evaluators, "avaliador está", "avaliadores estão")} com horário marcado fora d${title ? `a sessão "${title}"` : "e uma sessão"} (${plural(outside.length, "vínculo", "vínculos")}).`,
            data: {
              sessionId: occurrence.id,
              sessionTitle: title,
              startsAt: occurrence.startsAt,
              endsAt: occurrence.endsAt,
              evaluators,
              total: outside.length,
              items: outside.slice(0, MAX_LISTED_ASSIGNMENTS),
            },
          };
          alerts.push(alert);
        }
      }

      // 2) Sessão ativa: avaliador com avaliação aberta que não está conectado há tempo demais.
      if (group.temporalState === "active" && presence) {
        const openByEvaluator = new Map<string, { name: string; avatarUrl?: string; open: number }>();
        for (const project of group.projects) {
          for (const fa of project.formAssignments) {
            for (const row of fa.evaluators) {
              // Externo (magic link) não tem presença rastreada (sem socket) — nunca vira "sem conexão". Convidado com
              // conta avalia pelo link (também sem room do evento) e é bônus: idem.
              if (row.evaluator.isExternal || row.evaluator.isInvited) continue;
              if (!row.evaluation || !ACTIVE_OPEN_STATUSES.includes(row.evaluation.status)) continue;
              const current = openByEvaluator.get(row.evaluator.userId);
              openByEvaluator.set(row.evaluator.userId, {
                name: row.evaluator.name,
                avatarUrl: row.evaluator.avatarUrl,
                open: (current?.open ?? 0) + 1,
              });
            }
          }
        }

        const sessionStartMs = Date.parse(occurrence.startsAt);
        for (const [evaluatorId, info] of openByEvaluator) {
          if (presence.onlineIds.has(evaluatorId)) continue;
          // Sem registro (nunca visto) ou visto antes da sessão: a contagem de ausência começa no início da sessão.
          const absentSinceMs = Math.max(presence.lastSeenAt[evaluatorId] ?? 0, sessionStartMs);
          if (nowMs - absentSinceMs < absentAfterMs) continue;

          const minutes = Math.floor((nowMs - absentSinceMs) / MINUTE_MS);
          const alert: EvaluatorAbsentAlert = {
            id: `evaluator_absent:${occurrence.id}:${evaluatorId}`,
            kind: "evaluator_absent",
            severity: "warning",
            message: `${info.name} está sem conexão há ${minutes} min, com ${plural(info.open, "avaliação aberta", "avaliações abertas")} em ${label(title)}.`,
            data: {
              evaluatorId,
              evaluatorName: info.name,
              ...(info.avatarUrl ? { avatarUrl: info.avatarUrl } : {}),
              sessionId: occurrence.id,
              sessionTitle: title,
              openEvaluations: info.open,
              absentSince: new Date(absentSinceMs).toISOString(),
              absentMinutes: minutes,
            },
          };
          alerts.push(alert);
        }
      }

      // 3) Sessão que já terminou e deixou avaliação sem enviar.
      if (group.temporalState === "ended") {
        const evaluators = new Set<string>();
        let open = 0;
        for (const project of group.projects) {
          for (const fa of project.formAssignments) {
            for (const row of fa.evaluators) {
              if (!row.evaluation || !NOT_DONE_STATUSES.includes(row.evaluation.status)) continue;
              open += 1;
              evaluators.add(row.evaluator.userId);
            }
          }
        }
        if (open > 0) {
          const alert: EvaluationsOverdueAlert = {
            id: `evaluations_overdue:${occurrence.id}`,
            kind: "evaluations_overdue",
            severity: "warning",
            message: `${title ? `"${title}"` : "A sessão"} terminou com ${plural(open, "avaliação em aberto", "avaliações em aberto")} de ${plural(evaluators.size, "avaliador", "avaliadores")}.`,
            data: { sessionId: occurrence.id, sessionTitle: title, endedAt: occurrence.endsAt, openEvaluations: open, evaluators: evaluators.size },
          };
          alerts.push(alert);
        }
      }
    }
  }

  // Críticos primeiro; depois por tipo; empate mantém a ordem de descoberta (sessões já vêm por início).
  const severityRank = (alert: LiveAlert) => (alert.severity === "critical" ? 0 : 1);
  return alerts
    .map((alert, index) => ({ alert, index }))
    .sort(
      (a, b) =>
        severityRank(a.alert) - severityRank(b.alert) ||
        KIND_ORDER.indexOf(a.alert.kind) - KIND_ORDER.indexOf(b.alert.kind) ||
        a.index - b.index,
    )
    .map(({ alert }) => alert);
};
