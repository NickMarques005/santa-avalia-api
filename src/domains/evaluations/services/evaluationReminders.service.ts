import {
    claimAvailableNotice,
    claimPendingReminder,
    findActiveSessions,
    findLiveEvents,
    findPendingReminderGroups,
    findRestrictedAssignmentIds,
    findScheduledAwaitingNotice,
    findSessionAssignments,
    releaseAvailableNotice,
    releasePendingReminder,
} from "../repositories/evaluationReminders.repository";
import { notifyEvaluationsAvailable, notifyPendingEvaluations } from "./evaluationNotifications.service";
import { computeReminderCutoffs, groupByEvaluator } from "../utils/evaluationReminder.helper";
import { resolveEventSettings } from "@domains/events/helpers/resolveEventSettings";

/**
 * Varreduras do loop de manutenção para os avisos ao avaliador (Fase 4a-7): #15 "a sessão abriu" e #16 "lembrete de
 * pendências". O Mongo é a fonte da verdade (marcadores nas próprias avaliações) e a reivindicação é atômica — só quem
 * grava o marcador envia; se enfileirar falhar, o claim volta e a próxima passada tenta de novo.
 */

const REMINDER_GROUP_LIMIT = 200;

export interface EvaluationSweepReport {
    candidates: number;
    sent: number;
}

/** #15 — avaliações `scheduled` de vínculo RESTRITO cuja sessão está acontecendo agora, ainda sem aviso. Um aviso por avaliador/evento. */
export const runEvaluationAvailableSweep = async (now: Date = new Date()): Promise<EvaluationSweepReport> => {
    const events = await findLiveEvents();
    if (events.length === 0) return { candidates: 0, sent: 0 };
    const eventNameById = new Map(events.map((event) => [event.id, event.name]));

    const sessions = await findActiveSessions(events.map((event) => event.id), now);
    if (sessions.length === 0) return { candidates: 0, sent: 0 };
    const sessionTitleById = new Map(sessions.map((session) => [session.id, session.title]));

    const sessionAssignments = await findSessionAssignments(sessions.map((session) => session.id));
    const restricted = await findRestrictedAssignmentIds(sessionAssignments.map((row) => row.formAssignmentId));
    const titleByAssignment = new Map<string, string | null>();
    for (const row of sessionAssignments) {
        if (restricted.has(row.formAssignmentId)) titleByAssignment.set(row.formAssignmentId, sessionTitleById.get(row.sessionId) ?? null);
    }

    const waiting = await findScheduledAwaitingNotice(Array.from(titleByAssignment.keys()));
    const groups = groupByEvaluator(
        waiting.map((row) => ({ ...row, sessionTitle: titleByAssignment.get(row.formAssignmentId) ?? null })),
    );

    let sent = 0;
    for (const group of groups) {
        try {
            const claimed = await claimAvailableNotice(group.evaluationIds, now);
            if (claimed === 0) continue; // outra instância já avisou
            try {
                await notifyEvaluationsAvailable({
                    event: { id: group.eventId, name: eventNameById.get(group.eventId) ?? "" },
                    evaluatorId: group.evaluatorId,
                    evaluationIds: group.evaluationIds,
                    sessionTitles: group.sessionTitles,
                });
                sent++;
            } catch (err) {
                await releaseAvailableNotice(group.evaluationIds, now);
                console.error(`(evaluationReminders) Não foi possível enfileirar o aviso "sessão abriu" do avaliador ${group.evaluatorId}; será tentado de novo.`, err);
            }
        } catch (err) {
            console.error(`❌ (evaluationReminders) Falha no aviso "sessão abriu" do avaliador ${group.evaluatorId}:`, err);
        }
    }
    return { candidates: groups.length, sent };
};

/** #16 — lembrete de pendências: no máximo 1 por avaliador/evento a cada 24 h, só para avaliação com 3 h de existência. */
export const runPendingReminderSweep = async (now: Date = new Date()): Promise<EvaluationSweepReport> => {
    // O evento pode desligar a cobrança (`notifications.reminders.pendingEvaluations`); ligada por padrão.
    const events = (await findLiveEvents()).filter((event) => resolveEventSettings(event.settings).notifications.reminders.pendingEvaluations);
    if (events.length === 0) return { candidates: 0, sent: 0 };
    const eventNameById = new Map(events.map((event) => [event.id, event.name]));

    const cutoffs = computeReminderCutoffs(now);
    const groups = await findPendingReminderGroups(events.map((event) => event.id), cutoffs, REMINDER_GROUP_LIMIT);

    let sent = 0;
    for (const group of groups) {
        try {
            const claimed = await claimPendingReminder(group.evaluationIds, now, cutoffs.remindedBefore);
            if (claimed === 0) continue; // outra instância já lembrou
            try {
                await notifyPendingEvaluations({
                    event: { id: group.eventId, name: eventNameById.get(group.eventId) ?? "" },
                    evaluatorId: group.evaluatorId,
                    count: claimed,
                    now,
                });
                sent++;
            } catch (err) {
                await releasePendingReminder(group.evaluationIds, now);
                console.error(`(evaluationReminders) Não foi possível enfileirar o lembrete do avaliador ${group.evaluatorId}; será tentado de novo.`, err);
            }
        } catch (err) {
            console.error(`❌ (evaluationReminders) Falha no lembrete do avaliador ${group.evaluatorId}:`, err);
        }
    }
    return { candidates: groups.length, sent };
};

/** Passada do loop de manutenção: as duas varreduras em sequência; só loga quando enviou alguma coisa. */
export const runEvaluationNotificationSweeps = async () => {
    const available = await runEvaluationAvailableSweep();
    const pending = await runPendingReminderSweep();
    if (available.sent > 0 || pending.sent > 0) {
        console.log("🔔 (evaluationReminders) Avisos de avaliação enviados pelo varredor:", { available, pending });
    }
    return { available, pending };
};
