/**
 * Avisos de avaliação ao avaliador (Fase 4a-7; matriz D3 #14 a #16) — regras de TEMPO e de TEXTO, puras e sem Mongo.
 * As varreduras (`services/evaluationReminders.service.ts`) consultam o Mongo (a fonte da verdade: marcadores
 * `availableNotifiedAt`/`pendingReminderSentAt` nas próprias avaliações) e usam estas funções para decidir e redigir.
 */

const HOUR_MS = 60 * 60 * 1000;

/** Lembrete de pendências: no máximo 1 por avaliador/evento a cada 24 h (D3: ≤1 push/dia). */
export const PENDING_REMINDER_INTERVAL_MS = 24 * HOUR_MS;
/** Só lembra de avaliação com 3 h de existência: logo após o início já houve o aviso "evento começou" (#9). */
export const PENDING_REMINDER_FIRST_DELAY_MS = 3 * HOUR_MS;

export interface ReminderCutoffs {
    /** Só entram avaliações criadas até este instante (já "esperaram" o atraso inicial). */
    createdBefore: Date;
    /** Um grupo só é elegível se o último lembrete dele é anterior a este instante (ou nunca houve). */
    remindedBefore: Date;
}

export const computeReminderCutoffs = (
    now: Date,
    opts: { firstDelayMs?: number; intervalMs?: number } = {},
): ReminderCutoffs => ({
    createdBefore: new Date(now.getTime() - (opts.firstDelayMs ?? PENDING_REMINDER_FIRST_DELAY_MS)),
    remindedBefore: new Date(now.getTime() - (opts.intervalMs ?? PENDING_REMINDER_INTERVAL_MS)),
});

/** `lastReminderAt` ausente = nunca lembrou ⇒ elegível. */
export const isReminderDue = (lastReminderAt: Date | string | null | undefined, now: Date, intervalMs = PENDING_REMINDER_INTERVAL_MS): boolean => {
    if (!lastReminderAt) return true;
    const last = lastReminderAt instanceof Date ? lastReminderAt : new Date(lastReminderAt);
    if (Number.isNaN(last.getTime())) return true;
    return now.getTime() - last.getTime() >= intervalMs;
};

/** Bucket de 24 h — parte da `dedupeKey` do lembrete, para o BullMQ também barrar um 2º aviso do mesmo dia. */
export const reminderDayBucket = (now: Date): number => Math.floor(now.getTime() / PENDING_REMINDER_INTERVAL_MS);

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export const buildAssignedMessage = (opts: { projectName: string; eventName: string }): { title: string; message: string } => ({
    title: "Nova avaliação para você",
    message: `Você foi designado para avaliar ${bold(opts.projectName)} em ${bold(opts.eventName)}.`,
});

/** `scheduledAt` nulo = a organização tirou o horário marcado. `formattedMoment` já vem no fuso do evento ("12/10 às 14:00"). */
export const buildScheduleChangedMessage = (opts: { projectName: string; eventName: string; formattedMoment: string | null }): { title: string; message: string } => ({
    title: "Horário da avaliação alterado",
    message: opts.formattedMoment
        ? `O horário da sua avaliação de ${bold(opts.projectName)} em ${bold(opts.eventName)} agora é ${opts.formattedMoment}.`
        : `O horário marcado para a sua avaliação de ${bold(opts.projectName)} em ${bold(opts.eventName)} foi removido.`,
});

export const buildUnassignedMessage = (opts: { projectName: string; eventName: string }): { title: string; message: string } => ({
    title: "Designação removida",
    message: `Você não é mais avaliador(a) de ${bold(opts.projectName)} em ${bold(opts.eventName)}.`,
});

export const buildAvailableMessage =(opts: { count: number; eventName: string; sessionTitles?: string[] }): { title: string; message: string } => {
    const titles = Array.from(new Set((opts.sessionTitles ?? []).filter(Boolean)));
    const where = titles.length === 1 ? ` (${titles[0]})` : "";
    return {
        title: plural(opts.count, "Avaliação liberada", "Avaliações liberadas"),
        message: `${opts.count} ${plural(opts.count, "avaliação foi liberada", "avaliações foram liberadas")} em ${bold(opts.eventName)}${where} — a sessão começou.`,
    };
};

export const buildPendingReminderMessage = (opts: { count: number; eventName: string }): { title: string; message: string } => ({
    title: "Avaliações pendentes",
    message: `Você tem ${opts.count} ${plural(opts.count, "avaliação pendente", "avaliações pendentes")} em ${bold(opts.eventName)}.`,
});

/** Agrupa linhas por avaliador somando as avaliações de cada um (e juntando os títulos de sessão distintos). */
export const groupByEvaluator = <T extends { evaluationId: string; evaluatorId: string; eventId: string; sessionTitle?: string | null }>(
    rows: T[],
): { evaluatorId: string; eventId: string; evaluationIds: string[]; sessionTitles: string[] }[] => {
    const groups = new Map<string, { evaluatorId: string; eventId: string; evaluationIds: string[]; sessionTitles: string[] }>();
    for (const row of rows) {
        const key = `${row.eventId}:${row.evaluatorId}`;
        const group = groups.get(key) ?? { evaluatorId: row.evaluatorId, eventId: row.eventId, evaluationIds: [], sessionTitles: [] };
        group.evaluationIds.push(row.evaluationId);
        if (row.sessionTitle && !group.sessionTitles.includes(row.sessionTitle)) group.sessionTitles.push(row.sessionTitle);
        groups.set(key, group);
    }
    return Array.from(groups.values());
};
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
