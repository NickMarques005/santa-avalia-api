import { BadRequestError, ConflictError, NotFoundError, userSafeMessage } from "@utils/errors";
import { finalizeEventEvaluations } from "@domains/evaluations/services/evaluation.service";
import { cancelEventLifecycleJobs, syncEventLifecycleJobs } from "@resources/queues/workers/system/eventScheduleLifecycle/eventScheduleLifecycle.job";
import type { AcademicEvent } from "@app-types/features/event/event.types";
import * as eventLifecycleRepo from "../repositories/eventLifecycle.repository";
import { formatEventDateTime } from "../helpers/eventDateFormat.helper";
import { describeLifecycleActions, getScheduledEndAt } from "../helpers/eventLifecyclePlan.helper";
import { EventLifecycleNotifications } from "./eventLifecycleNotifications.service";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { revokeEventFormDocsEditing } from "@resources/yjs/formYjsDoc";
import { Types } from "mongoose";
import { attachmentStorageService } from "@resources/storage/services/attachmentStorage.service";
import { evaluationAttachmentsPrefix } from "@domains/evaluations/utils/attachments/evaluationAttachment.helper";
import { deleteEvaluationsByEvent, findEvaluationIdsWithAttachmentsByEvent } from "@domains/evaluations/repositories/evaluations.repository";
import { deleteProjectResultsByEvent } from "@domains/evaluations/repositories/projectResult.repository";
import { resetSessionActivityByEvent } from "@domains/eventSessions/repositories/eventSession.repository";
import { MAX_EXTENSION_MS, emitSocket, loadMappedEvent, mapEvent, recordLifecycleActivity, resolveActor, safely } from "./eventTransition.shared";

// ─── Cancelamento ──────────────────────────────────────────────────────────────────────────────────────

/**
 * `draft|upcoming|in_progress → cancelled`. Cancela os jobs e anula as avaliações abertas (`not_evaluated`;
 * as já enviadas ficam). Não arquiva formulários nem reabre depois (reabrir está fora de escopo). Só eventos
 * que chegaram a ser publicados avisam os membros.
 */
export const cancelEvent = async (
  eventId: string,
  opts: { actorUid: string; reason: string },
): Promise<AcademicEvent> => {
  const snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);
  if (!snapshot || snapshot.isDeleted) throw new NotFoundError("Evento não encontrado.");
  if (snapshot.isArchived) throw new ConflictError("Evento arquivado — desarquive para cancelar.", "EVENT_ARCHIVED");
  if (!describeLifecycleActions(snapshot).canCancel) {
    throw new ConflictError(`Evento com status "${snapshot.status}" não pode ser cancelado.`);
  }

  const cancelled = await eventLifecycleRepo.transitionToCancelled(eventId, new Date(), opts.reason);
  if (!cancelled) throw new ConflictError("O evento mudou de estado enquanto você o cancelava — atualize e tente de novo.");
  const wasPublished = snapshot.isPublished === true;

  // Best-effort: o status `cancelled` já vale e todo processador confere o status antes de agir — job velho é no-op.
  await safely("cancelar jobs", () => cancelEventLifecycleJobs(eventId));
  await safely("anular avaliações abertas", () => finalizeEventEvaluations(eventId));
  revokeEventFormDocsEditing(eventId);

  const event = mapEvent(cancelled);
  const { actor, notifyActor, excludeUserId } = await resolveActor(opts.actorUid);

  await safely("activity de cancelamento", () =>
    recordLifecycleActivity(
      event,
      "event-cancelled",
      `${actor ? bold(actor.name) : "Um organizador"} cancelou o evento ${bold(event.name)}. Motivo: ${opts.reason}`,
      actor,
    ),
  );
  await safely("socket de cancelamento", () => emitSocket(event, "cancelled", actor));
  if (wasPublished) {
    await safely("avisos de cancelamento", () =>
      EventLifecycleNotifications.notifyEventCancelled(event, { reason: opts.reason, actor: notifyActor, excludeUserId }),
    );
  }
  return event;
};

/**
 * Retirar o cancelamento: `cancelled → draft`. Fica tudo o que existia antes do evento começar (estrutura, membros,
 * convites, histórico); some o que a execução criou — avaliações (com respostas e anexos), resultados e os marcadores
 * de atividade das sessões. Republicar recria as avaliações no próximo início (convite externo reaproveita o link).
 * A limpeza vem ANTES da virada e propaga erro: um rascunho com avaliações antigas voltaria com elas ao republicar.
 */
export const reopenCancelledEvent = async (eventId: string, opts: { actorUid: string }): Promise<AcademicEvent> => {
  const snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);
  if (!snapshot || snapshot.isDeleted) throw new NotFoundError("Evento não encontrado.");
  if (snapshot.isArchived) throw new ConflictError("Evento arquivado — desarquive para retirar o cancelamento.", "EVENT_ARCHIVED");
  if (snapshot.status !== "cancelled") throw new ConflictError("Só um evento cancelado pode ter o cancelamento retirado.");

  const eventOid = new Types.ObjectId(eventId);
  const withFiles = await findEvaluationIdsWithAttachmentsByEvent(eventOid);
  await Promise.allSettled(
    withFiles.map((row) => attachmentStorageService.deleteByPrefix(evaluationAttachmentsPrefix(String(row._id)))),
  );
  await Promise.all([
    deleteEvaluationsByEvent(eventOid),
    deleteProjectResultsByEvent(eventOid),
    resetSessionActivityByEvent(eventOid),
  ]);

  const reopened = await eventLifecycleRepo.transitionCancelledToDraft(eventId);
  if (!reopened) throw new ConflictError("O evento mudou de estado enquanto você retirava o cancelamento — atualize e tente de novo.");

  const event = mapEvent(reopened);
  const { actor } = await resolveActor(opts.actorUid);
  await safely("activity de retirada do cancelamento", () =>
    recordLifecycleActivity(
      event,
      "event-reopened",
      `${actor ? bold(actor.name) : "Um organizador"} retirou o cancelamento do evento ${bold(event.name)}, que voltou a ser rascunho.`,
      actor,
    ),
  );
  await safely("socket de retirada do cancelamento", () => emitSocket(event, "reopened", actor));
  return event;
};

// ─── Prorrogação ───────────────────────────────────────────────────────────────────────────────────────

/**
 * Prorroga o fim (`extendedEndAt`) — só `upcoming|in_progress`, só para depois do fim atual. Não mexe em
 * slots/sessões. Reagenda `event-end` e `event-ending-soon`; um job de fim antigo que disparar mesmo assim
 * vira no-op (seu `scheduledFor` já não é o fim atual). Se o reagendamento falhar a prorrogação VALE: o
 * reconciliador recria o job e, no pior caso, encerra por varredura no novo horário.
 */
export const extendEvent = async (
  eventId: string,
  opts: { actorUid: string; newEndAt: Date; reason: string },
): Promise<AcademicEvent> => {
  const now = new Date();
  const snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);
  if (!snapshot || snapshot.isDeleted) throw new NotFoundError("Evento não encontrado.");
  if (snapshot.isArchived) throw new ConflictError("Evento arquivado — desarquive para estender.", "EVENT_ARCHIVED");
  if (!describeLifecycleActions(snapshot).canExtend) {
    throw new ConflictError(`Evento com status "${snapshot.status ?? "draft"}" não pode ser estendido.`);
  }

  const previousEndAt = getScheduledEndAt(snapshot);
  if (!previousEndAt) throw new BadRequestError("O evento não tem horário de término definido.");
  if (Number.isNaN(opts.newEndAt.getTime())) throw new BadRequestError("Data de término inválida.");
  if (opts.newEndAt.getTime() <= now.getTime()) throw new BadRequestError("O novo término precisa estar no futuro.");
  if (opts.newEndAt.getTime() <= previousEndAt.getTime()) {
    throw new BadRequestError(
      `O novo término precisa ser posterior ao término atual (${formatEventDateTime(previousEndAt)}).`,
    );
  }
  if (opts.newEndAt.getTime() - previousEndAt.getTime() > MAX_EXTENSION_MS) {
    throw new BadRequestError("A prorrogação não pode passar de 30 dias de uma vez.");
  }

  const updated = await eventLifecycleRepo.setExtendedEndAt(eventId, {
    previousEndAt,
    newEndAt: opts.newEndAt,
    reason: opts.reason,
    now,
  });
  if (!updated) {
    throw new ConflictError("O evento mudou enquanto você o estendia (outra prorrogação ou encerramento) — atualize e tente de novo.");
  }

  await safely("reagendar jobs após prorrogação", () => syncEventLifecycleJobs(updated.toObject() as never));

  const event = mapEvent(updated);
  const { actor, notifyActor, excludeUserId } = await resolveActor(opts.actorUid);

  await safely("activity de prorrogação", () =>
    recordLifecycleActivity(
      event,
      "event-extended",
      `${actor ? bold(actor.name) : "Um organizador"} estendeu o evento ${bold(event.name)} até ${formatEventDateTime(opts.newEndAt)}. Motivo: ${opts.reason}`,
      actor,
    ),
  );
  await safely("socket de prorrogação", () => emitSocket(event, "extended", actor));
  await safely("avisos de prorrogação", () =>
    EventLifecycleNotifications.notifyEventExtended(event, {
      newEndAt: opts.newEndAt,
      reason: opts.reason,
      actor: notifyActor,
      excludeUserId,
    }),
  );
  return event;
};

// ─── Falha de transição automática ─────────────────────────────────────────────────────────────────────

const truncate = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);

/**
 * Registra uma transição automática que falhou depois de esgotar as tentativas (#13). Só a PRIMEIRA falha de
 * cada tipo gera activity + aviso aos organizadores; as seguintes (reconciliador) apenas incrementam `attempts`,
 * que também limita quantas vezes o reconciliador insiste.
 */
export const recordTransitionFailure = async (eventId: string, kind: "start" | "complete", error: unknown) => {
  const snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);
  if (!snapshot) return;
  // Vai para a atividade, o aviso e o DTO do evento — nunca o erro cru (o detalhe técnico fica no log).
  const message = truncate(userSafeMessage(error, "Erro inesperado na transição automática."), 500);
  const previous = snapshot.lifecycle?.lastTransitionError;
  const attempts = (previous && previous.kind === kind ? (previous.attempts ?? 0) : 0) + 1;

  await eventLifecycleRepo.setTransitionError(eventId, { kind, message, at: new Date(), attempts });
  if (attempts > 1) return;

  const event = await loadMappedEvent(eventId);
  if (!event) return;
  await safely("activity de falha", () =>
    recordLifecycleActivity(
      event,
      "event-lifecycle-failed",
      `Falha ao ${kind === "start" ? "iniciar" : "encerrar"} automaticamente o evento ${bold(event.name)}: ${message}`,
    ),
  );
  await safely("aviso de falha", () => EventLifecycleNotifications.notifyLifecycleFailure(event, { kind, message }));
};
