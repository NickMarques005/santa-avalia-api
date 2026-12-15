import { ConflictError, NotFoundError } from "@utils/errors";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { getEventResultsService } from "@domains/evaluations/services/consolidation.service";
import { hasAwardWinners } from "@domains/awards/services/award.service";
import type { AcademicEvent } from "@app-types/features/event/event.types";
import { isEventFinished } from "@app-types/features/event/event.structure.types";
import * as eventLifecycleRepo from "../repositories/eventLifecycle.repository";
import { EventLifecycleNotifications } from "./eventLifecycleNotifications.service";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { EVENT_NOT_COMPLETED_CODE, NO_RESULTS_TO_PUBLISH_CODE, RESULTS_ALREADY_PUBLISHED_CODE, RESULTS_NOT_FROZEN_CODE, emitSocket, mapEvent, recordLifecycleActivity, resolveActor, safely } from "./eventTransition.shared";

// ─── Publicação dos resultados ────────────────────────────────────────────────────────────────

/**
 * Libera os resultados do evento encerrado ao público/participantes (`lifecycle.resultsPublishedAt`). É uma decisão
 * do organizador, separada do encerramento: só com o evento encerrado (`closed`/`completed`), resultados congelados e ao
 * menos um projeto com nota OU uma premiação com vencedor. Enquanto publicado, descartar/restaurar avaliação e editar a
 * premiação são barrados — para revisar, retire a publicação. Os avisos saem só na 1ª publicação do evento (set-once).
 */
export const publishEventResults = async (eventId: string, opts: { actorUid: string }): Promise<AcademicEvent> => {
  const snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);
  if (!snapshot || snapshot.isDeleted) throw new NotFoundError("Evento não encontrado.");
  if (snapshot.isArchived) throw new ConflictError("Evento arquivado — desarquive para publicar os resultados.", "EVENT_ARCHIVED");
  if (!isEventFinished(snapshot.status)) {
    throw new ConflictError("Os resultados só podem ser publicados depois que o evento for encerrado.", EVENT_NOT_COMPLETED_CODE);
  }
  if (snapshot.lifecycle?.resultsPublishedAt) {
    throw new ConflictError("Os resultados deste evento já estão publicados.", RESULTS_ALREADY_PUBLISHED_CODE);
  }
  if (!snapshot.lifecycle?.rankFrozenAt) {
    throw new ConflictError(
      "Os resultados deste evento não foram congelados no encerramento, então não podem ser publicados.",
      RESULTS_NOT_FROZEN_CODE,
    );
  }
  const results = await getEventResultsService(eventId);
  if (results.summary.gradedCount === 0 && !(await hasAwardWinners({ type: "event", id: eventId }))) {
    throw new ConflictError(
      "Nenhum projeto recebeu nota nem premiação — não há resultado para publicar.",
      NO_RESULTS_TO_PUBLISH_CODE,
    );
  }

  const now = new Date();
  const actorOid = await resolveUserObjectId(opts.actorUid);
  const claimed = await eventLifecycleRepo.claimResultsPublication(eventId, now, actorOid ?? null);
  if (!claimed) {
    throw new ConflictError("O evento mudou de estado enquanto você publicava os resultados — atualize e tente de novo.");
  }

  const event = mapEvent(claimed);
  const { actor, notifyActor, excludeUserId } = await resolveActor(opts.actorUid);

  await safely("activity de publicação dos resultados", () =>
    recordLifecycleActivity(
      event,
      "event-results-published",
      `${actor ? bold(actor.name) : "Um organizador"} publicou os resultados do evento ${bold(event.name)}.`,
      actor,
    ),
  );
  await safely("socket de publicação dos resultados", () => emitSocket(event, "results_published", actor));
  await safely("avisos de resultados publicados", async () => {
    if (await eventLifecycleRepo.claimResultsNotice(eventId, now)) {
      await EventLifecycleNotifications.notifyResultsPublished(event, { actor: notifyActor, excludeUserId });
    }
  });
  return event;
};

/** Retira os resultados do público (reversível: dá para publicar de novo). Sem aviso — só a 1ª publicação notifica. */
export const unpublishEventResults = async (eventId: string, opts: { actorUid: string }): Promise<AcademicEvent> => {
  const snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);
  if (!snapshot || snapshot.isDeleted) throw new NotFoundError("Evento não encontrado.");
  if (!snapshot.lifecycle?.resultsPublishedAt) {
    throw new ConflictError("Os resultados deste evento não estão publicados.", "RESULTS_NOT_PUBLISHED");
  }

  const cleared = await eventLifecycleRepo.clearResultsPublication(eventId);
  if (!cleared) throw new ConflictError("Os resultados já foram retirados — atualize e tente de novo.", "RESULTS_NOT_PUBLISHED");

  const event = mapEvent(cleared);
  const { actor } = await resolveActor(opts.actorUid);
  await safely("activity de retirada dos resultados", () =>
    recordLifecycleActivity(
      event,
      "event-results-unpublished",
      `${actor ? bold(actor.name) : "Um organizador"} retirou a publicação dos resultados do evento ${bold(event.name)}.`,
      actor,
    ),
  );
  await safely("socket de retirada dos resultados", () => emitSocket(event, "results_unpublished", actor));
  return event;
};
