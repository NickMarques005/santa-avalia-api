import { ConflictError } from "@utils/errors";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { claimPresentationAwardsPublished, clearPresentationAwardsPublished } from "../repositories/awardRefs.repository";
import { loadPresentationForActor } from "@domains/presentations/helpers/presentationAccess.helper";
import { NotificationService } from "@domains/notifications/services/notification.service";
import { hasAwardWinners } from "./award.service";

/**
 * Divulgar a premiação da apresentação (a apresentação não tem "publicar resultados" como o evento): só encerrada e
 * com ao menos um prêmio com vencedor. Avisa criador + participantes só na 1ª divulgação (dedupe por apresentação).
 */
export const publishPresentationAwardsService = async (uid: string, presentationId: string) => {
  const { doc, userId } = await loadPresentationForActor(uid, presentationId, "manage");
  if (doc.status !== "finished") throw new ConflictError("Encerre a apresentação antes de divulgar a premiação.", "PRESENTATION_NOT_FINISHED");
  if (doc.awardsPublishedAt) throw new ConflictError("A premiação já está divulgada.", "AWARDS_ALREADY_PUBLISHED");
  if (!(await hasAwardWinners({ type: "presentation", id: presentationId }))) {
    throw new ConflictError("Nenhuma premiação tem projeto premiado — não há o que divulgar.", "NO_AWARDS_TO_PUBLISH");
  }
  const now = new Date();
  if (!(await claimPresentationAwardsPublished(doc._id, now))) throw new ConflictError("A premiação já está divulgada.", "AWARDS_ALREADY_PUBLISHED");

  const recipients = Array.from(
    new Set([String(doc.creatorId), ...(doc.participants ?? []).map((p) => String(p.userId))]),
  ).filter((id) => id !== userId);
  await Promise.allSettled(
    recipients.map((recipient) =>
      NotificationService.dispatchNotification({
        userId: recipient,
        type: "presentation",
        trigger: "award_received",
        subType: "presentation_awards_published",
        title: "Premiação divulgada",
        message: `A premiação da apresentação ${bold(doc.name)} foi divulgada.`,
        dedupeKey: `presentation-awards:${presentationId}`,
        content: { presentationId, presentationName: doc.name, metadata: { imageUrl: doc.image?.url ?? null } },
      }),
    ),
  );
  return { awardsPublishedAt: now.toISOString() };
};

/** Retira a divulgação (reversível; sem novo aviso ao divulgar de novo). Destrava a edição da premiação. */
export const unpublishPresentationAwardsService = async (uid: string, presentationId: string) => {
  const { doc } = await loadPresentationForActor(uid, presentationId, "manage");
  if (!doc.awardsPublishedAt) throw new ConflictError("A premiação não está divulgada.", "AWARDS_NOT_PUBLISHED");
  await clearPresentationAwardsPublished(doc._id);
  return { awardsPublishedAt: null };
};
