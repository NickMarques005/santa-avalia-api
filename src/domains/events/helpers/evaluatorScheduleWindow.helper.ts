import { DateTime } from "luxon";
import { DEFAULT_EVENT_TIMEZONE } from "./effectiveEventDates.helper";

/**
 * Horário marcado de cada avaliador (`FormAssignment.gradedEvaluators[].scheduledAt`) x a janela em que ele
 * pode acontecer. Mesma regra que o front aplica ao salvar o vínculo e ao mover de sessão
 * (`getEvaluatorsOutsideWindow`) — aqui ela vale também na prontidão de publicação, porque o horário pode
 * ficar incompatível depois (período do evento alterado, sessão sincronizada/colada, etc).
 *
 * - Vínculo com sessão atual e `restrictedToSessionPeriod` (default true): o horário precisa estar dentro de
 *   [startsAt, endsAt] da sessão.
 * - Sem sessão designada, ou sessão só informativa (`restrictedToSessionPeriod === false`): vale o período do
 *   evento (só a DATA, no fuso do evento — o evento não tem janela de horário única, só por slot/sessão).
 * - Vínculo numa sessão desatualizada é ignorado: já é bloqueado à parte (`sessions_orphaned_assigned`) e a
 *   janela dele vai ser trocada ao sincronizar, então apontar o avaliador contra ela só confundiria.
 */
export type EvaluatorScheduleViolationKind = "session" | "period";

export interface ScheduleCheckAssignment {
  id: string;
  projectId: string;
  restrictedToSessionPeriod?: boolean | null;
  evaluators: ReadonlyArray<{
    userId: string;
    name: string;
    scheduledAt?: Date | string | null;
  }>;
}

export interface ScheduleCheckSession {
  startsAt: Date;
  endsAt: Date;
  orphaned?: boolean;
}

export interface ScheduleCheckPeriod {
  startDate?: string | null;
  endDate?: string | null;
  timezone?: string | null;
}

export interface EvaluatorScheduleViolation {
  kind: EvaluatorScheduleViolationKind;
  formAssignmentId: string;
  projectId: string;
  userId: string;
  name: string;
  scheduledAt: Date;
  /** Janela da sessão contra a qual o horário foi reprovado — null quando a regra aplicada foi o período. */
  session: { startsAt: Date; endsAt: Date } | null;
}

const toValidDate = (value: Date | string | null | undefined): Date | null => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

export const findEvaluatorScheduleViolations = (params: {
  assignments: readonly ScheduleCheckAssignment[];
  /** formAssignmentId -> sessão em que o vínculo está designado. */
  sessionByAssignmentId: ReadonlyMap<string, ScheduleCheckSession>;
  period?: ScheduleCheckPeriod | null;
}): EvaluatorScheduleViolation[] => {
  const { assignments, sessionByAssignmentId, period } = params;
  const zone = period?.timezone || DEFAULT_EVENT_TIMEZONE;
  const periodStart = period?.startDate || null;
  // Evento de um dia só: endDate pode vir vazio, e o último dia é o próprio startDate.
  const periodEnd = period?.endDate || periodStart;
  const violations: EvaluatorScheduleViolation[] = [];

  for (const assignment of assignments) {
    const session = sessionByAssignmentId.get(assignment.id) ?? null;
    const restrictedToSession = assignment.restrictedToSessionPeriod !== false;
    if (session && restrictedToSession && session.orphaned) continue;

    for (const evaluator of assignment.evaluators) {
      const scheduledAt = toValidDate(evaluator.scheduledAt);
      if (!scheduledAt) continue;

      const base = {
        formAssignmentId: assignment.id,
        projectId: assignment.projectId,
        userId: evaluator.userId,
        name: evaluator.name,
        scheduledAt,
      };

      if (session && restrictedToSession) {
        const outside =
          scheduledAt.getTime() < session.startsAt.getTime() || scheduledAt.getTime() > session.endsAt.getTime();
        if (outside) {
          violations.push({
            ...base,
            kind: "session",
            session: { startsAt: session.startsAt, endsAt: session.endsAt },
          });
        }
        continue;
      }

      // Sem startDate o período é inválido/ausente — `period_missing` já bloqueia, não há contra o que comparar.
      if (!periodStart || !periodEnd) continue;
      const day = DateTime.fromJSDate(scheduledAt, { zone }).toISODate();
      if (day && (day < periodStart || day > periodEnd)) {
        violations.push({ ...base, kind: "period", session: null });
      }
    }
  }

  return violations;
};

/** "12/10 às 14:00" no fuso do evento. */
export const formatScheduleMoment = (date: Date, zone: string = DEFAULT_EVENT_TIMEZONE): string =>
  DateTime.fromJSDate(date, { zone }).toFormat("dd/MM 'às' HH:mm");

/** "10/10" a partir de "YYYY-MM-DD". */
export const formatScheduleDay = (isoDate: string): string => DateTime.fromISO(isoDate).toFormat("dd/MM");
