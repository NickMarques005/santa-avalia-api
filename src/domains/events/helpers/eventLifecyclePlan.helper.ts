/**
 * Regras PURAS do ciclo de vida agendado do evento (Fase 2) — sem Mongo/Redis/BullMQ, por isso testáveis
 * (`eventLifecyclePlan.helper.test.ts`). Quem tem efeito colateral (jobs, transições) só aplica o que estas
 * funções decidem: o Mongo é a fonte da verdade e o BullMQ é apenas o "acelerador" de precisão (plano D2).
 */
import { isEventFinished, type EventStatus } from "@app-types/features/event/event.structure.types";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export const LIFECYCLE_JOB_KINDS = [
  "event-start",
  "event-end",
  "event-reminder-24h",
  "event-reminder-1h",
  "event-ending-soon",
] as const;
export type LifecycleJobKind = (typeof LIFECYCLE_JOB_KINDS)[number];

/** Antecedência dos lembretes (#7, #8) e do aviso de "falta pouco" (#10). */
export const REMINDER_24H_LEAD_MS = 24 * HOUR_MS;
export const REMINDER_1H_LEAD_MS = HOUR_MS;
export const ENDING_SOON_LEAD_MS = 30 * MINUTE_MS;

/** Folga de relógio entre Node e Redis: um job que dispara "um pouco cedo" não pode virar no-op. */
export const SCHEDULE_CLOCK_TOLERANCE_MS = 2_000;
/**
 * O reconciliador só assume transições vencidas há mais que isso — antes, o job preciso ainda pode
 * estar prestes a disparar e ambos disputariam a mesma transição à toa.
 */
export const SWEEPER_GRACE_MS = 30_000;
/** Efeitos pendentes (marcador ausente) só são retomados pelo reconciliador depois desta idade. */
export const PENDING_EFFECTS_MIN_AGE_MS = 2 * MINUTE_MS;
export const SWEEPER_RETRY_BACKOFF_MS = 5 * MINUTE_MS;
export const SWEEPER_MAX_ATTEMPTS = 10;

type DateLike = Date | string | number | null | undefined;

/** Subconjunto do evento que as regras leem — aceita documento `lean()` ou DTO (datas em ISO). */
export interface LifecycleEventSnapshot {
  status?: EventStatus | string | null;
  isPublished?: boolean | null;
  isArchived?: boolean | null;
  isDeleted?: boolean | null;
  effectiveStartAt?: DateLike;
  effectiveEndAt?: DateLike;
  extendedEndAt?: DateLike;
  actualStartAt?: DateLike;
  actualEndAt?: DateLike;
  lifecycle?: {
    startEffectsDoneAt?: DateLike;
    endEffectsDoneAt?: DateLike;
    rankFrozenAt?: DateLike;
    resultsPublishedAt?: DateLike;
    lastTransitionError?: { attempts?: number | null; at?: DateLike } | null;
  } | null;
}

export const toDate = (value: DateLike): Date | null => {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

export const lifecycleJobId = (kind: LifecycleJobKind, eventId: string) => `${kind}:${eventId}`;

/** Início agendado = o derivado do período (`effectiveStartAt`). Iniciar antes só grava `actualStartAt`. */
export const getScheduledStartAt = (event: LifecycleEventSnapshot): Date | null => toDate(event.effectiveStartAt);

/**
 * Fim que vale para agendar/encerrar: o prorrogado (`extendedEndAt`) quando posterior ao derivado do período.
 * Prorrogar nunca encurta (um `extendedEndAt` anterior ao período é ignorado).
 */
export const getScheduledEndAt = (event: LifecycleEventSnapshot): Date | null => {
  const base = toDate(event.effectiveEndAt);
  const extended = toDate(event.extendedEndAt);
  if (extended && (!base || extended.getTime() > base.getTime())) return extended;
  return base;
};

/** Evento que o agendador pode mexer: publicado, vivo (não arquivado/removido) e ainda em curso no fluxo. */
export const isEventSchedulable = (event: LifecycleEventSnapshot): boolean =>
  event.isPublished === true &&
  event.isArchived !== true &&
  event.isDeleted !== true &&
  (event.status === "upcoming" || event.status === "in_progress");

export interface PlannedLifecycleJob {
  kind: LifecycleJobKind;
  jobId: string;
  /** Quando o job deve disparar (passado ⇒ dispara já). */
  runAt: Date;
  /**
   * O horário "de negócio" que motivou o job (início para start/lembretes, fim para end/ending-soon).
   * Vai no payload: se o horário do evento mudar (prorrogação), o job antigo vê a diferença e vira no-op.
   */
  scheduledFor: Date;
}

/**
 * Plano completo de jobs do evento num instante. `event-end` vem SEMPRE primeiro (quem agenda confere que
 * ele existe antes de criar o resto). Lembretes cujo horário já passou não entram; `event-start` no passado
 * entra (dispara já) — a ordem start→end é garantida pelo serviço de transição, não pela ordem dos jobs.
 */
export const planLifecycleJobs = (
  eventId: string,
  event: LifecycleEventSnapshot,
  now: Date = new Date(),
): PlannedLifecycleJob[] => {
  if (!isEventSchedulable(event)) return [];
  const start = getScheduledStartAt(event);
  const end = getScheduledEndAt(event);
  if (!start || !end) return [];

  const jobs: PlannedLifecycleJob[] = [];
  const add = (kind: LifecycleJobKind, runAt: Date, scheduledFor: Date) =>
    jobs.push({ kind, jobId: lifecycleJobId(kind, eventId), runAt, scheduledFor });

  add("event-end", end, end);

  if (event.status === "upcoming") {
    add("event-start", start, start);
    const reminder24h = new Date(start.getTime() - REMINDER_24H_LEAD_MS);
    if (reminder24h.getTime() > now.getTime()) add("event-reminder-24h", reminder24h, start);
    const reminder1h = new Date(start.getTime() - REMINDER_1H_LEAD_MS);
    if (reminder1h.getTime() > now.getTime()) add("event-reminder-1h", reminder1h, start);
  }

  const endingSoon = new Date(end.getTime() - ENDING_SOON_LEAD_MS);
  if (endingSoon.getTime() > now.getTime() && endingSoon.getTime() > start.getTime()) {
    add("event-ending-soon", endingSoon, end);
  }

  return jobs;
};

/** Job velho: o horário que o motivou já não é o horário atual do evento (prorrogação/reagendamento). */
export const isJobStale = (
  kind: LifecycleJobKind,
  scheduledFor: DateLike,
  event: LifecycleEventSnapshot,
): boolean => {
  const job = toDate(scheduledFor);
  if (!job) return false; // job legado (sem payload de horário): quem chama confere o relógio
  const current =
    kind === "event-end" || kind === "event-ending-soon" ? getScheduledEndAt(event) : getScheduledStartAt(event);
  if (!current) return true;
  return Math.abs(current.getTime() - job.getTime()) > SCHEDULE_CLOCK_TOLERANCE_MS;
};

export type DueTransition = "start" | "complete" | null;

/**
 * Transição que já deveria ter acontecido. `complete` inclui o caso "nunca chegou a iniciar e o fim já
 * passou" (o serviço encadeia start→complete). `graceMs` = folga antes de o reconciliador assumir.
 */
export const detectDueTransition = (
  event: LifecycleEventSnapshot,
  now: Date = new Date(),
  graceMs = 0,
): DueTransition => {
  if (!isEventSchedulable(event)) return null;
  const cutoff = now.getTime() - graceMs;
  const end = getScheduledEndAt(event);
  if (end && end.getTime() <= cutoff) return "complete";
  if (event.status === "upcoming") {
    const start = getScheduledStartAt(event);
    if (start && start.getTime() <= cutoff) return "start";
  }
  return null;
};

const isOlderThan = (date: DateLike, now: Date, minAgeMs: number) => {
  const d = toDate(date);
  return !!d && now.getTime() - d.getTime() >= minAgeMs;
};

/**
 * Evento que virou `in_progress` mas não concluiu os efeitos de início (avaliações/avisos): o processo caiu
 * entre a transição e os efeitos, ou os retries do job se esgotaram. Eventos antigos (sem `actualStartAt`)
 * nunca contam — não se re-dispara "evento começou" para o que já estava em andamento antes da Fase 2.
 */
export const hasPendingStartEffects = (
  event: LifecycleEventSnapshot,
  now: Date = new Date(),
  minAgeMs = PENDING_EFFECTS_MIN_AGE_MS,
): boolean =>
  event.isDeleted !== true &&
  event.isArchived !== true &&
  event.status === "in_progress" &&
  !event.lifecycle?.startEffectsDoneAt &&
  isOlderThan(event.actualStartAt, now, minAgeMs);

/** Idem para o encerramento (`closed`/`completed` sem o marcador de efeitos finais). */
export const hasPendingEndEffects = (
  event: LifecycleEventSnapshot,
  now: Date = new Date(),
  minAgeMs = PENDING_EFFECTS_MIN_AGE_MS,
): boolean =>
  event.isDeleted !== true &&
  event.isArchived !== true &&
  isEventFinished(event.status as EventStatus | null | undefined) &&
  !event.lifecycle?.endEffectsDoneAt &&
  isOlderThan(event.actualEndAt, now, minAgeMs);

/**
 * O reconciliador não pode martelar um evento que falha sempre: espera um intervalo entre tentativas e
 * desiste depois de `SWEEPER_MAX_ATTEMPTS` (a partir daí só o organizador, pelos endpoints manuais).
 */
export const canSweeperRetry = (event: LifecycleEventSnapshot, now: Date = new Date()): boolean => {
  const error = event.lifecycle?.lastTransitionError;
  if (!error) return true;
  if ((error.attempts ?? 1) >= SWEEPER_MAX_ATTEMPTS) return false;
  return isOlderThan(error.at, now, SWEEPER_RETRY_BACKOFF_MS);
};

export interface LifecycleActions {
  canStart: boolean;
  canComplete: boolean;
  canExtend: boolean;
  canCancel: boolean;
}

/** O que o organizador pode fazer AGORA (só estado — a permissão é checada à parte). Alimenta os botões da Fase 3. */
export const describeLifecycleActions = (event: LifecycleEventSnapshot): LifecycleActions => {
  const alive = event.isArchived !== true && event.isDeleted !== true;
  const published = event.isPublished === true;
  return {
    canStart: alive && published && event.status === "upcoming",
    canComplete: alive && published && event.status === "in_progress",
    canExtend: alive && published && (event.status === "upcoming" || event.status === "in_progress"),
    canCancel:
      alive && (!event.status || event.status === "draft" || event.status === "upcoming" || event.status === "in_progress"),
  };
};
