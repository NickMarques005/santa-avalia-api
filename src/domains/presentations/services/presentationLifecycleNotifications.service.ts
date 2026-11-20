import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { NotificationService } from "@domains/notifications/services/notification.service";
import type { NotificationTrigger } from "@domains/notifications/policy/notificationPolicy";
import { resolveDeliveryChannels } from "@domains/notificationPreferences/services/notificationPreference.service";
import { UserModel } from "@domains/users/models/user.model";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { addTransactionalEmailJob } from "@resources/queues/workers/mail/transactionalEmail/transactionalEmail.job";
import { mailTemplates } from "@resources/mail/mailTemplates/mailTemplates";
import { PresentationModel } from "../models/presentation.model";
import { PresentationProjectModel } from "../models/presentation-project.model";

/**
 * Avisos do ciclo de vida da apresentação: começou e foi encerrada. Vão para o criador + participantes, menos quem
 * fez a ação. O front mostra um popup para cada um (pipeline de popups das notificações) e marca como lido ao
 * dispensar. Best-effort: a transição já foi persistida, então falha de aviso nunca a desfaz.
 */

type PresentationLean = {
  name: string;
  image?: { url?: string } | null;
  creatorId: unknown;
  participants?: { userId: unknown }[];
  startedAt?: Date | null;
  finishedAt?: Date | null;
};

const loadPresentation = (presentationId: string) =>
  PresentationModel.findById(presentationId)
    .select("name image creatorId participants.userId startedAt finishedAt")
    .lean<PresentationLean>();

const recipientsOf = (doc: PresentationLean, excludeUserId: string) =>
  Array.from(new Set([String(doc.creatorId), ...(doc.participants ?? []).map((p) => String(p.userId))])).filter(
    (userId) => userId !== excludeUserId,
  );

const dispatch = async (
  presentationId: string,
  doc: PresentationLean,
  recipients: string[],
  draft: { trigger: NotificationTrigger; subType: string; title: string; message: string; dedupeKey: string; metadata: Record<string, unknown> },
) => {
  const results = await Promise.allSettled(
    recipients.map((userId) =>
      NotificationService.dispatchNotification({
        userId,
        type: "presentation",
        trigger: draft.trigger,
        subType: draft.subType,
        title: draft.title,
        message: draft.message,
        dedupeKey: draft.dedupeKey,
        content: { presentationId, presentationName: doc.name, metadata: draft.metadata },
      }),
    ),
  );
  const failed = results.filter((r) => r.status === "rejected").length;
  if (failed > 0) console.error(`(presentationLifecycle) ${failed}/${recipients.length} "${draft.trigger}" não enfileiradas.`);
};

const time = (value: Date | null | undefined) => (value ? new Date(value).getTime() : Date.now());

export const notifyPresentationStarted = async (presentationId: string, startedByUserId: string) => {
  try {
    const doc = await loadPresentation(presentationId);
    if (!doc) return;
    const recipients = recipientsOf(doc, startedByUserId);
    if (recipients.length === 0) return;

    await dispatch(presentationId, doc, recipients, {
      trigger: "presentation_started",
      subType: "started",
      title: "Apresentação em andamento",
      message: `A apresentação ${bold(doc.name)} começou.`,
      dedupeKey: `presentation-started:${presentationId}:${time(doc.startedAt)}`,
      metadata: { imageUrl: doc.image?.url ?? null },
    });
  } catch (err) {
    console.error("(presentationLifecycle) Falha ao notificar o início:", err);
  }
};

/** Encerrada: popup + e-mail (respeitando a preferência de e-mail da categoria "results" de cada um). */
export const notifyPresentationFinished = async (presentationId: string, finishedByUserId: string) => {
  try {
    const doc = await loadPresentation(presentationId);
    if (!doc) return;
    const recipients = recipientsOf(doc, finishedByUserId);
    if (recipients.length === 0) return;

    const [projectCount, evaluationCount] = await Promise.all([
      PresentationProjectModel.countDocuments({ presentationId }),
      EvaluationModel.countDocuments({ presentationId, status: "completed" }),
    ]);

    await dispatch(presentationId, doc, recipients, {
      trigger: "presentation_finished",
      subType: "finished",
      title: "Apresentação encerrada",
      message: `A apresentação ${bold(doc.name)} foi encerrada. Os resultados já estão disponíveis.`,
      dedupeKey: `presentation-finished:${presentationId}:${time(doc.finishedAt)}`,
      metadata: { imageUrl: doc.image?.url ?? null, projectCount, evaluationCount },
    });

    const frontBase = process.env.FRONTEND_BASE_URL?.replace(/\/$/, "") ?? "";
    const resultsUrl = `${frontBase}/app/desktop/workspace/minhas-apresentacoes/${presentationId}/resultados`;
    const users = await UserModel.find({ _id: { $in: recipients } }).select("name email").lean();

    await Promise.allSettled(
      users.map(async (user) => {
        if (!user.email) return;
        const { email } = await resolveDeliveryChannels(String(user._id), "presentation_finished");
        if (!email) return;
        const mail = mailTemplates.presentationFinished({
          name: user.name ?? "",
          presentationName: doc.name,
          projectCount,
          evaluationCount,
          resultsUrl,
        });
        await addTransactionalEmailJob({ type: "prebuilt", payload: { email: user.email, ...mail } });
      }),
    );
  } catch (err) {
    console.error("(presentationLifecycle) Falha ao notificar o encerramento:", err);
  }
};
