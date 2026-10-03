import { NotificationService } from "@domains/notifications/services/notification.service";
import { ProjectModel } from "@domains/projects/models/project.model";
import { FormModel } from "@domains/forms/models/form.model";

/**
 * Notificações de avaliação para o AVALIADOR (matriz D3: #14 a #17). Só decide quem recebe e com que gatilho; os canais
 * reais saem da política + preferências no processador. Best-effort: a ação de gestão já foi persistida, então falha de
 * aviso nunca falha (nem repete) a ação.
 */

export interface EvaluationNotificationTarget {
    id: string;
    evaluatorId: string;
    projectId: string;
    formId: string;
}

/** Link do avaliador para a tela de avaliar — só com a URL do front configurada (o app também resolve por `metadata`). */
const evaluationLink = (evaluationId: string): string | undefined => {
    const base = process.env.FRONTEND_BASE_URL?.replace(/\/$/, "");
    return base ? `${base}/app/avaliacoes/avaliar/${evaluationId}` : undefined;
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
}): Promise<void> => {
    const { evaluation, event, reopenedAt } = opts;
    try {
        const { projectName, formTitle } = await loadLabels(evaluation.projectId, evaluation.formId);
        await NotificationService.dispatchNotification({
            userId: evaluation.evaluatorId,
            type: "event",
            trigger: "evaluation_reopened",
            subType: "evaluation_reopened",
            title: "Avaliação reaberta",
            message: `A avaliação de "${projectName}" ("${formTitle}") foi reaberta pela organização — você pode editá-la e enviar novamente.`,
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
