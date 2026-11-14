import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { NotificationService } from "@domains/notifications/services/notification.service";
import { ProjectModel } from "@domains/projects/models/project.model";
import { FormModel } from "@domains/forms/models/form.model";
import {
    buildAssignedMessage,
    buildAvailableMessage,
    buildPendingReminderMessage,
    buildScheduleChangedMessage,
    buildUnassignedMessage,
    reminderDayBucket,
} from "../utils/evaluationReminder.helper";

/**
 * Notificações de avaliação para o AVALIADOR (matriz D3: #14 a #17). Só decide quem recebe e com que gatilho; os canais
 * reais saem da política + preferências no processador.
 *
 * `notifyEvaluationReopened` (#17) e `notifyEvaluationsAssigned` (#14) são best-effort: a ação já foi persistida e falha
 * de aviso nunca a falha. `notifyEvaluationsAvailable` (#15) e `notifyPendingEvaluations` (#16) PROPAGAM o erro de
 * enfileirar — as varreduras reivindicam o aviso no Mongo antes de enviar e precisam saber da falha para devolver o claim.
 */

export interface EvaluationNotificationTarget {
    id: string;
    evaluatorId: string;
    projectId: string;
    formId: string;
}

const frontBase = () => process.env.FRONTEND_BASE_URL?.replace(/\/$/, "");

/** Link do avaliador para a tela de avaliar — só com a URL do front configurada (o app também resolve por `metadata`). */
const evaluationLink = (evaluationId: string): string | undefined => {
    const base = frontBase();
    return base ? `${base}/app/avaliacoes/avaliar/${evaluationId}` : undefined;
};

/** Link para "Minhas avaliações" — usado quando o aviso cobre várias avaliações. */
const evaluationsListLink = (): string | undefined => {
    const base = frontBase();
    return base ? `${base}/app/avaliacoes` : undefined;
};

const loadLabels = async (projectId: string, formId: string) => {
    const [project, form] = await Promise.all([
        ProjectModel.findById(projectId).select("name").lean(),
        FormModel.findById(formId).select("title").lean(),
    ]);
    return { projectName: project?.name ?? "o projeto", formTitle: form?.title ?? "o formulário" };
};

/** #17 — o organizador reabriu uma avaliação já enviada/ausente: o avaliador volta a poder editar e enviar. */
export const notifyEvaluationReopened = async (opts: {
    evaluation: EvaluationNotificationTarget;
    event: { id: string; name: string };
    reopenedAt: Date;
    reason?: string | null;
}): Promise<void> => {
    const { evaluation, event, reopenedAt, reason } = opts;
    try {
        const { projectName, formTitle } = await loadLabels(evaluation.projectId, evaluation.formId);
        await NotificationService.dispatchNotification({
            userId: evaluation.evaluatorId,
            type: "event",
            trigger: "evaluation_reopened",
            subType: "evaluation_reopened",
            title: "Avaliação reaberta",
            message: `A avaliação de ${bold(projectName)} (${bold(formTitle)}) foi reaberta pela organização — você pode editá-la e enviar novamente.${reason ? ` Motivo: ${reason}` : ""}`,
            // 1 aviso por reabertura (uma segunda reabertura da mesma avaliação é outro fato).
            dedupeKey: `evaluation-reopened:${evaluation.id}:${reopenedAt.getTime()}`,
            content: {
                eventId: event.id,
                eventName: event.name,
                redirectTo: evaluationLink(evaluation.id),
                metadata: { evaluationId: evaluation.id, projectId: evaluation.projectId },
            },
        });
    } catch (err) {
        console.error("(evaluationNotifications) Falha ao enfileirar o aviso de avaliação reaberta:", err);
    }
};

/**
 * #14 — avaliador designado a um projeto que entrou no ar com o evento JÁ em andamento (o início do evento já avisou
 * quem tinha avaliação: #9). Um aviso por avaliador, com a lista das avaliações que ganhou neste projeto.
 */
export const notifyEvaluationsAssigned = async (opts: {
    event: { id: string; name: string };
    projectId: string;
    evaluations: { id: string; evaluatorId: string }[];
}): Promise<void> => {
    const { event, projectId, evaluations } = opts;
    try {
        if (evaluations.length === 0) return;
        const project = await ProjectModel.findById(projectId).select("name").lean();
        const { title, message } = buildAssignedMessage({ projectName: project?.name ?? "um projeto", eventName: event.name });

        const evaluationIdsByEvaluator = new Map<string, string[]>();
        for (const evaluation of evaluations) {
            const list = evaluationIdsByEvaluator.get(evaluation.evaluatorId) ?? [];
            list.push(evaluation.id);
            evaluationIdsByEvaluator.set(evaluation.evaluatorId, list);
        }

        const results = await Promise.allSettled(
            Array.from(evaluationIdsByEvaluator, ([evaluatorId, ids]) =>
                NotificationService.dispatchNotification({
                    userId: evaluatorId,
                    type: "event",
                    trigger: "evaluation_assigned",
                    subType: "evaluation_assigned",
                    title,
                    message,
                    dedupeKey: `evaluation-assigned:${event.id}:${projectId}:${evaluatorId}`,
                    content: {
                        eventId: event.id,
                        eventName: event.name,
                        redirectTo: ids.length === 1 ? evaluationLink(ids[0]) : evaluationsListLink(),
                        metadata: { projectId, evaluationIds: ids },
                    },
                }),
            ),
        );
        const failed = results.filter((result) => result.status === "rejected").length;
        if (failed > 0) console.error(`(evaluationNotifications) ${failed}/${results.length} avisos de designação não foram enfileirados.`);
    } catch (err) {
        console.error("(evaluationNotifications) Falha ao montar os avisos de designação:", err);
    }
};

/**
 * Horário de avaliador alterado (ou removido) no vínculo com o evento em andamento. Um aviso por avaliador; o minuto na
 * `dedupeKey` deixa um segundo ajuste, mais tarde, gerar outro aviso sem que um reenvio imediato duplique.
 */
export const notifyEvaluationScheduleChanged = async (opts: {
    event: { id: string; name: string };
    projectId: string;
    changes: { evaluatorId: string; evaluationIds: string[]; formattedMoment: string | null }[];
}): Promise<void> => {
    const { event, projectId, changes } = opts;
    try {
        if (changes.length === 0) return;
        const project = await ProjectModel.findById(projectId).select("name").lean();
        const minute = Math.floor(Date.now() / 60_000);
        const results = await Promise.allSettled(
            changes.map(({ evaluatorId, evaluationIds, formattedMoment }) => {
                const { title, message } = buildScheduleChangedMessage({ projectName: project?.name ?? "um projeto", eventName: event.name, formattedMoment });
                return NotificationService.dispatchNotification({
                    userId: evaluatorId,
                    type: "event",
                    trigger: "evaluation_schedule_changed",
                    subType: "evaluation_schedule_changed",
                    title,
                    message,
                    dedupeKey: `evaluation-schedule-changed:${event.id}:${projectId}:${evaluatorId}:${minute}`,
                    content: {
                        eventId: event.id,
                        eventName: event.name,
                        redirectTo: evaluationIds.length === 1 ? evaluationLink(evaluationIds[0]) : evaluationsListLink(),
                        metadata: { projectId, evaluationIds },
                    },
                });
            }),
        );
        const failed = results.filter((result) => result.status === "rejected").length;
        if (failed > 0) console.error(`(evaluationNotifications) ${failed}/${results.length} avisos de mudança de horário não foram enfileirados.`);
    } catch (err) {
        console.error("(evaluationNotifications) Falha ao montar os avisos de mudança de horário:", err);
    }
};

/** Avaliador tirado do projeto com o evento em andamento (só sai quem ainda não tinha trabalho nele). */
export const notifyEvaluatorsUnassigned = async (opts: {
    event: { id: string; name: string };
    projectId: string;
    evaluatorIds: string[];
}): Promise<void> => {
    const { event, projectId, evaluatorIds } = opts;
    try {
        if (evaluatorIds.length === 0) return;
        const project = await ProjectModel.findById(projectId).select("name").lean();
        const { title, message } = buildUnassignedMessage({ projectName: project?.name ?? "um projeto", eventName: event.name });
        const minute = Math.floor(Date.now() / 60_000);
        const results = await Promise.allSettled(
            evaluatorIds.map((evaluatorId) =>
                NotificationService.dispatchNotification({
                    userId: evaluatorId,
                    type: "event",
                    trigger: "evaluation_unassigned",
                    subType: "evaluation_unassigned",
                    title,
                    message,
                    dedupeKey: `evaluation-unassigned:${event.id}:${projectId}:${evaluatorId}:${minute}`,
                    content: { eventId: event.id, eventName: event.name, redirectTo: evaluationsListLink(), metadata: { projectId } },
                }),
            ),
        );
        const failed = results.filter((result) => result.status === "rejected").length;
        if (failed > 0) console.error(`(evaluationNotifications) ${failed}/${results.length} avisos de designação removida não foram enfileirados.`);
    } catch (err) {
        console.error("(evaluationNotifications) Falha ao montar os avisos de designação removida:", err);
    }
};

/** #15 — a janela da sessão abriu e o avaliador tem avaliação liberada. Propaga falha de enfileirar (o claim é devolvido pela varredura). */
export const notifyEvaluationsAvailable = async (opts: {
    event: { id: string; name: string };
    evaluatorId: string;
    evaluationIds: string[];
    sessionTitles?: string[];
}): Promise<void> => {
    const { event, evaluatorId, evaluationIds } = opts;
    const { title, message } = buildAvailableMessage({ count: evaluationIds.length, eventName: event.name, sessionTitles: opts.sessionTitles });
    await NotificationService.dispatchNotification({
        userId: evaluatorId,
        type: "event",
        trigger: "evaluation_available",
        subType: "evaluation_available",
        title,
        message,
        dedupeKey: `evaluation-available:${event.id}:${evaluatorId}:${evaluationIds[0]}`,
        content: {
            eventId: event.id,
            eventName: event.name,
            redirectTo: evaluationIds.length === 1 ? evaluationLink(evaluationIds[0]) : evaluationsListLink(),
            metadata: { evaluationIds },
        },
    });
};

/** #16 — lembrete diário de avaliações pendentes (≤ 1 por avaliador/evento). Propaga falha de enfileirar. */
export const notifyPendingEvaluations = async (opts: {
    event: { id: string; name: string };
    evaluatorId: string;
    count: number;
    now: Date;
}): Promise<void> => {
    const { event, evaluatorId, count, now } = opts;
    const { title, message } = buildPendingReminderMessage({ count, eventName: event.name });
    await NotificationService.dispatchNotification({
        userId: evaluatorId,
        type: "event",
        trigger: "evaluation_pending_reminder",
        subType: "evaluation_pending_reminder",
        title,
        message,
        dedupeKey: `evaluation-pending:${event.id}:${evaluatorId}:${reminderDayBucket(now)}`,
        content: {
            eventId: event.id,
            eventName: event.name,
            redirectTo: evaluationsListLink(),
            metadata: { pendingCount: count },
        },
    });
};
