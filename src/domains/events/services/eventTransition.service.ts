import { BadRequestError, ConflictError, NotFoundError, userSafeMessage } from "@utils/errors";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import * as userRepo from "@domains/users/repositories/user.repository";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { bulkCreateEvaluationsForEvent, finalizeEventEvaluations } from "@domains/evaluations/services/evaluation.service";
import { freezeEventResults, getEventResultsService } from "@domains/evaluations/services/consolidation.service";
import { closePublishedEventFormsService } from "@domains/forms/services/form.services";
import { triggerOnEventCompleteSchedulesService } from "@domains/reports/services/reportSchedule.service";
import {
  cancelEventLifecycleJobs,
  syncEventLifecycleJobs,
} from "@resources/queues/workers/system/eventScheduleLifecycle/eventScheduleLifecycle.job";
import type { AcademicEvent } from "@app-types/features/event/event.types";
import { isEventFinished } from "@app-types/features/event/event.structure.types";
import type { EventActivityKind } from "@app-types/features/activity/activity.types";
import type { EventLifecycleSubType } from "@app-types/features/event/event.socket.types";
import * as eventLifecycleRepo from "../repositories/eventLifecycle.repository";
import * as eventCoreRepo from "../repositories/eventCore.repository";
import { emitEventLifecycleSocket } from "../helpers/emitEventLifecycleSocket.helper";
import { scheduleEventProgress } from "./eventProgress.service";
import { checkAndNotifyMainTaskProgress } from "./eventMainTasks.service";
import { DEFAULT_EVENT_TIMEZONE } from "../helpers/effectiveEventDates.helper";
import { formatEventDateTime } from "../helpers/eventDateFormat.helper";
import {
  LifecycleActions,
  LifecycleEventSnapshot,
  SCHEDULE_CLOCK_TOLERANCE_MS,
  describeLifecycleActions,
  getScheduledEndAt,
  getScheduledStartAt,
  isJobStale,
  toDate,
} from "../helpers/eventLifecyclePlan.helper";
import {
  EventLifecycleNotifications,
  LifecycleActor,
  PendingEvaluationsSummary,
} from "./eventLifecycleNotifications.service";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { revokeEventFormDocsEditing } from "@resources/yjs/formYjsDoc";
import { Types } from "mongoose";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { ProjectResultModel } from "@domains/evaluations/models/projectResult.model";
import { EventSessionModel } from "@domains/eventSessions/models/eventSession.model";
import { attachmentStorageService } from "@resources/storage/services/attachmentStorage.service";
import { evaluationAttachmentsPrefix } from "@domains/evaluations/utils/attachments/evaluationAttachment.helper";

/**
 * Serviço ÚNICO de transições do ciclo de vida do evento (Fase 2). O job do BullMQ, o reconciliador e os
 * endpoints manuais chamam EXATAMENTE estas funções — não existe um segundo caminho que possa divergir.
 *
 * Princípios:
 * - Mongo é a fonte da verdade: cada função relê o evento e só age se estado/horário ainda batem (job velho
 *   = no-op silencioso).
 * - A mudança de status é um `findOneAndUpdate` com o estado de origem no filtro: só um executor vence.
 * - Os efeitos (avaliações, avisos…) são idempotentes e guardados por MARCADORES (`lifecycle.*EffectsDoneAt`):
 *   se o processo cair entre a transição e os efeitos, o retry do job ou o reconciliador os retomam — antes,
 *   o guard de status já tinha mudado e os efeitos se perdiam.
 * - Falha propaga (o BullMQ tenta de novo); os avisos/socket/activity são best-effort e nunca repetem a transição.
 */

export type TransitionReason = "schedule" | "sweeper" | "manual";

export interface TransitionOptions {
  reason: TransitionReason;
  /** Firebase uid de quem acionou (só `manual`). */
  actorUid?: string | null;
  /** Horário de negócio que motivou o job — se já não é o atual, a chamada vira no-op. */
  scheduledFor?: string | null;
}

export interface TransitionResult {
  /** true só se ESTA chamada mudou o status. */
  transitioned: boolean;
  skipped?: "not_applicable" | "stale" | "not_due";
  event?: AcademicEvent;
}

/** Código do 409 quando encerrar manualmente exige ciência das avaliações ainda abertas. */
export const EVENT_HAS_PENDING_EVALUATIONS_CODE = "EVENT_HAS_PENDING_EVALUATIONS";
/** Publicar os resultados exige evento encerrado (409 com este código no `code`). */
export const EVENT_NOT_COMPLETED_CODE = "EVENT_NOT_COMPLETED";
/** O evento encerrou sem congelar os resultados (encerrado antes da Fase 5) — não há o que publicar. */
export const RESULTS_NOT_FROZEN_CODE = "RESULTS_NOT_FROZEN";
export const RESULTS_ALREADY_PUBLISHED_CODE = "RESULTS_ALREADY_PUBLISHED";
/** Nenhum projeto ranqueado (evento sem nota) — publicar mostraria um resultado vazio. */
export const NO_RESULTS_TO_PUBLISH_CODE = "NO_RESULTS_TO_PUBLISH";
/** Prorrogar mais que isso de uma vez é quase certamente erro de digitação (ex.: ano trocado). */
export const MAX_EXTENSION_MS = 30 * 24 * 60 * 60 * 1000;

const mapEvent = (doc: unknown): AcademicEvent =>
  formatEntityId(doc as object, { removeV: true, dateToIso: true, deep: true }) as AcademicEvent;

const loadMappedEvent = async (eventId: string): Promise<AcademicEvent | null> => {
  const doc = await eventCoreRepo.findEventById(eventId);
  return doc ? mapEvent(doc) : null;
};

/** Best-effort: registra e segue — efeito colateral nunca pode falhar/repetir a transição já persistida. */
const safely = async (label: string, fn: () => Promise<unknown> | unknown) => {
  try {
    await fn();
  } catch (err) {
    console.error(`(eventTransition) Falha em "${label}":`, err);
  }
};

interface ResolvedActor {
  actor?: ReturnType<typeof buildActivityActor>;
  notifyActor?: LifecycleActor;
  /** ObjectId (string) do ator — para não notificar quem executou a ação. */
  excludeUserId?: string | null;
}

const resolveActor = async (actorUid?: string | null): Promise<ResolvedActor> => {
  if (!actorUid) return {};
  const [user, oid] = await Promise.all([userRepo.findUserByUid(actorUid), resolveUserObjectId(actorUid)]);
  const actor = user ? buildActivityActor(user) : undefined;
  return {
    actor,
    notifyActor: actor ? { id: actor.id, name: actor.name, avatarUrl: actor.avatarUrl ?? undefined } : undefined,
    excludeUserId: oid ? String(oid) : null,
  };
};

const recordLifecycleActivity = (
  event: AcademicEvent,
  kind: EventActivityKind,
  message: string,
  actor?: ResolvedActor["actor"],
) =>
  recordEventActivity({
    eventId: event.id,
    kind,
    scope: "event-info",
    message,
    entity: { type: "event-info", label: event.name, avatarUrl: event.image?.url ?? null },
    actor,
  });

/** Iniciar/encerrar/cancelar mexem nos contadores das avaliações (criam, finalizam ou anulam) — o painel recalcula. */
const PROGRESS_SUBTYPES: EventLifecycleSubType[] = ["started", "closed", "cancelled"];

const emitSocket = (event: AcademicEvent, subType: EventLifecycleSubType, actor?: ResolvedActor["actor"]) => {
  emitEventLifecycleSocket(event, subType, actor?.id ?? "system");
  if (PROGRESS_SUBTYPES.includes(subType)) scheduleEventProgress(event.id);
};

/** Evento "vivo" para o agendador: publicado, não arquivado, não removido. */
const isLive = (s: LifecycleEventSnapshot) => s.isPublished === true && s.isArchived !== true && s.isDeleted !== true;

// ─── Início ────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Efeitos de início: (1) cria as avaliações — idempotente; se falhar, o marcador continua vazio e o retry/
 * reconciliador repetem; (2) reivindica o marcador — só o vencedor faz (3) activity + socket + avisos #9.
 */
const runStartEffects = async (eventId: string, opts: TransitionOptions) => {
  await bulkCreateEvaluationsForEvent(eventId);

  const claimed = await eventLifecycleRepo.claimStartEffects(eventId, new Date());
  if (!claimed) return;

  const event = mapEvent(claimed);
  const manual = opts.reason === "manual";
  const { actor, notifyActor, excludeUserId } = await resolveActor(manual ? opts.actorUid : null);

  await safely("activity de início", () =>
    recordLifecycleActivity(
      event,
      "event-started",
      manual && actor
        ? `${bold(actor.name)} iniciou o evento ${bold(event.name)} antes do horário previsto.`
        : `O evento ${bold(event.name)} começou.`,
      actor,
    ),
  );
  await safely("socket de início", () => emitSocket(event, "started", actor));
  await safely("avisos de início", () =>
    EventLifecycleNotifications.notifyEventStarted(event, { manual, actor: notifyActor, excludeUserId }),
  );
};

/**
 * `upcoming → in_progress`. Automático (`schedule`/`sweeper`): silencioso quando não se aplica (arquivado,
 * despublicado, job velho, ainda não é hora). Manual: recusa com 409 fora de `upcoming`.
 * Se o evento já está `in_progress` mas os efeitos de início não terminaram, apenas os retoma.
 */
export const startEvent = async (eventId: string, opts: TransitionOptions): Promise<TransitionResult> => {
  const manual = opts.reason === "manual";
  const now = new Date();
  let snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);

  if (manual) {
    if (!snapshot || snapshot.isDeleted) throw new NotFoundError("Evento não encontrado.");
    if (snapshot.isArchived) throw new ConflictError("Evento arquivado — desarquive para iniciar.", "EVENT_ARCHIVED");
    if (!describeLifecycleActions(snapshot).canStart) {
      throw new ConflictError(
        snapshot.status === "in_progress"
          ? "O evento já está em andamento."
          : `Evento com status "${snapshot.status ?? "draft"}" não pode ser iniciado agora.`,
      );
    }
  } else {
    if (!snapshot || !isLive(snapshot) || (snapshot.status !== "upcoming" && snapshot.status !== "in_progress")) {
      return { transitioned: false, skipped: "not_applicable" };
    }
    // Horário/job velho só importa quando ainda falta virar o status. Se o evento já está `in_progress`
    // (ex.: iniciado antes pelo organizador) só restam os efeitos pendentes — esses rodam independente do relógio.
    if (snapshot.status === "upcoming") {
      if (opts.scheduledFor && isJobStale("event-start", opts.scheduledFor, snapshot)) {
        return { transitioned: false, skipped: "stale" };
      }
      const start = getScheduledStartAt(snapshot);
      if (!start || start.getTime() > now.getTime() + SCHEDULE_CLOCK_TOLERANCE_MS) {
        return { transitioned: false, skipped: "not_due" };
      }
    }
  }

  let transitioned = false;
  if (snapshot?.status === "upcoming") {
    const flipped = await eventLifecycleRepo.transitionToInProgress(eventId, now);
    transitioned = !!flipped;
    if (!flipped && manual) {
      throw new ConflictError("O evento mudou de estado enquanto você o iniciava — atualize e tente de novo.");
    }
    snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);
  }

  // `actualStartAt` só existe em eventos iniciados pela Fase 2 em diante: evento que já estava em andamento
  // antes dela não recebe retroativamente o aviso "começou".
  if (snapshot?.status === "in_progress" && snapshot.actualStartAt && !snapshot.lifecycle?.startEffectsDoneAt) {
    await runStartEffects(eventId, opts);
  }

  return { transitioned, event: manual || transitioned ? (await loadMappedEvent(eventId)) ?? undefined : undefined };
};

// ─── Encerramento ──────────────────────────────────────────────────────────────────────────────────────

/**
 * Passos que rodam ANTES de marcar `completed`, em ordem, todos idempotentes. Os resultados NÃO entram aqui: com
 * o evento ainda `in_progress` um envio de última hora (entre o passo e a virada) escaparia — o congelamento é o
 * passo pós-virada `freezeEventResults` (abaixo). "Travar" as avaliações é a guarda do evento (`completed` ⇒ 409 em
 * autosave/envio/lock — `getEvaluationEventBlock`) + o `not_evaluated` do primeiro passo; `lockedAt` é só do bloqueio
 * manual do organizador.
 */
const COMPLETE_PRE_STEPS: { name: string; run: (eventId: string) => Promise<unknown> }[] = [
  { name: "finalizar avaliações", run: (eventId) => finalizeEventEvaluations(eventId) },
  { name: "encerrar formulários", run: (eventId) => closePublishedEventFormsService(eventId) },
];

/** Efeitos finais: só quem reivindica o marcador dispara relatórios (`on_event_complete`), activity, socket e avisos. */
const runEndEffects = async (eventId: string, opts: TransitionOptions) => {
  const claimed = await eventLifecycleRepo.claimEndEffects(eventId, new Date());
  if (!claimed) return;

  const event = mapEvent(claimed);
  const manual = opts.reason === "manual";
  const { actor, notifyActor, excludeUserId } = await resolveActor(manual ? opts.actorUid : null);

  await safely("activity de encerramento", () =>
    recordLifecycleActivity(
      event,
      "event-completed",
      manual && actor
        ? `${bold(actor.name)} encerrou o evento ${bold(event.name)} antes do horário previsto.`
        : `O evento ${bold(event.name)} foi encerrado.`,
      actor,
    ),
  );
  revokeEventFormDocsEditing(eventId);
  await safely("socket de encerramento", () => emitSocket(event, "closed", actor));
  await safely("avisos de encerramento", () =>
    EventLifecycleNotifications.notifyEventCompleted(event, { manual, actor: notifyActor, excludeUserId }),
  );
  await safely("relatórios on_event_complete", () => triggerOnEventCompleteSchedulesService(eventId));
  // Tarefa principal "closed" (a conquista/fase do checklist do evento); nunca lança.
  await safely("conquista 'encerrado'", () => checkAndNotifyMainTaskProgress(eventId, manual ? opts.actorUid : null));
};

/**
 * `in_progress → closed` (encerrado). Automático: encadeia o início quando o fim venceu antes de o evento chegar a
 * iniciar (publicado com datas passadas, downtime). Manual: só de `in_progress`; se houver avaliações abertas
 * exige `acknowledgePending` (409 `EVENT_HAS_PENDING_EVALUATIONS` com o resumo em `details`).
 */
export const completeEvent = async (
  eventId: string,
  opts: TransitionOptions & { acknowledgePending?: boolean },
): Promise<TransitionResult> => {
  const manual = opts.reason === "manual";
  const now = new Date();
  let snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);

  if (manual) {
    if (!snapshot || snapshot.isDeleted) throw new NotFoundError("Evento não encontrado.");
    if (snapshot.isArchived) throw new ConflictError("Evento arquivado — desarquive para encerrar.", "EVENT_ARCHIVED");
    if (!describeLifecycleActions(snapshot).canComplete) {
      throw new ConflictError(
        snapshot.status === "upcoming"
          ? "O evento ainda não começou — inicie-o antes de encerrar (ou cancele-o)."
          : `Evento com status "${snapshot.status ?? "draft"}" não pode ser encerrado agora.`,
      );
    }
    const pending = await EventLifecycleNotifications.summarizePendingEvaluations(eventId);
    if (pending.total > 0 && !opts.acknowledgePending) {
      throw new ConflictError(
        `Há ${pending.total} ${pending.total === 1 ? "avaliação aberta" : "avaliações abertas"} de ${pending.evaluators} ${pending.evaluators === 1 ? "avaliador" : "avaliadores"}. Encerrar agora as marca como não avaliadas.`,
        EVENT_HAS_PENDING_EVALUATIONS_CODE,
        pending,
      );
    }
  } else {
    if (
      !snapshot ||
      !isLive(snapshot) ||
      (snapshot.status !== "upcoming" && snapshot.status !== "in_progress" && !isEventFinished(snapshot.status))
    ) {
      return { transitioned: false, skipped: "not_applicable" };
    }
    // Idem início: com o evento já encerrado (ex.: pelo organizador) só restam efeitos pendentes.
    if (!isEventFinished(snapshot.status)) {
      if (opts.scheduledFor && isJobStale("event-end", opts.scheduledFor, snapshot)) {
        return { transitioned: false, skipped: "stale" };
      }
      const end = getScheduledEndAt(snapshot);
      if (!end || end.getTime() > now.getTime() + SCHEDULE_CLOCK_TOLERANCE_MS) {
        return { transitioned: false, skipped: "not_due" };
      }
    }
  }

  // Fim venceu antes de o evento iniciar: o fim SEMPRE passa pelo início (nunca pula `upcoming` direto).
  if (snapshot?.status === "upcoming") {
    await startEvent(eventId, { reason: opts.reason === "manual" ? "schedule" : opts.reason });
    snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);
  }

  let transitioned = false;
  if (snapshot?.status === "in_progress") {
    // Queda entre a transição de início e seus efeitos: refaz antes de fechar, para que todo vínculo tenha
    // avaliação que possa virar `not_evaluated`.
    if (snapshot.actualStartAt && !snapshot.lifecycle?.startEffectsDoneAt) await runStartEffects(eventId, opts);

    for (const step of COMPLETE_PRE_STEPS) {
      await step.run(eventId);
    }
    const flipped = await eventLifecycleRepo.transitionToClosed(eventId, now);
    transitioned = !!flipped;
    if (!flipped && manual) {
      throw new ConflictError("O evento mudou de estado enquanto você o encerrava — atualize e tente de novo.");
    }
    snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);
  }

  if (isEventFinished(snapshot?.status) && snapshot?.actualEndAt && !snapshot.lifecycle?.endEffectsDoneAt) {
    // Congelar ANTES dos efeitos: relatórios `on_event_complete`/avisos leem o resultado definitivo. Sem `try`:
    // falha propaga (retry do job; o reconciliador retoma o encerrado sem `endEffectsDoneAt`) e o marcador só
    // entra no fim do congelamento, então refazer é seguro. Evento encerrado antes da Fase 5 (sem marcador, com
    // efeitos já feitos) não passa por aqui.
    if (!snapshot.lifecycle?.rankFrozenAt) await freezeEventResults(eventId, now);
    await runEndEffects(eventId, opts);
  }

  return { transitioned, event: manual || transitioned ? (await loadMappedEvent(eventId)) ?? undefined : undefined };
};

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
  const withFiles = await EvaluationModel.find({ eventId: eventOid, "attachments.0": { $exists: true } }).select("_id").lean().exec();
  await Promise.allSettled(
    withFiles.map((row) => attachmentStorageService.deleteByPrefix(evaluationAttachmentsPrefix(String(row._id)))),
  );
  await Promise.all([
    EvaluationModel.deleteMany({ eventId: eventOid }).exec(),
    ProjectResultModel.deleteMany({ eventId: eventOid }).exec(),
    EventSessionModel.updateMany({ eventId: eventOid }, { $set: { startedActivityAt: null, completedActivityAt: null } }).exec(),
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

// ─── Publicação dos resultados (Fase 6) ────────────────────────────────────────────────────────────────

/**
 * Libera os resultados do evento encerrado ao público/participantes (`lifecycle.resultsPublishedAt`). É uma decisão
 * do organizador, separada do encerramento: só com o evento encerrado (`closed`/`completed`), resultados congelados (Fase 5) e ao menos um
 * projeto ranqueado. Enquanto publicado, descartar/restaurar avaliação é barrado (`RESULTS_PUBLISHED`) — para revisar,
 * retire a publicação. Os avisos #19/#21 saem só na 1ª publicação do evento (marcador set-once).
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
  if (results.summary.rankedCount === 0) {
    throw new ConflictError("Nenhum projeto recebeu nota — não há resultado para publicar.", NO_RESULTS_TO_PUBLISH_CODE);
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

// ─── Leitura ───────────────────────────────────────────────────────────────────────────────────────────

export interface EventLifecycleInfo {
  status: string | null;
  isPublished: boolean;
  isArchived: boolean;
  timezone: string;
  /** Início/fim que valem para agendar (fim já considera a prorrogação). */
  scheduledStartAt: string | null;
  scheduledEndAt: string | null;
  /** Fim do período (sem prorrogação). */
  originalEndAt: string | null;
  extendedEndAt: string | null;
  actualStartAt: string | null;
  actualEndAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  /** Resultados congelados no encerramento (Fase 5) — pré-condição para publicar. */
  rankFrozenAt: string | null;
  /** Resultados liberados ao público/participantes (Fase 6); `null` = não publicados. */
  resultsPublishedAt: string | null;
  lastExtension: { previousEndAt: string; newEndAt: string; reason: string; at: string } | null;
  lastTransitionError: { kind: "start" | "complete"; message: string; at: string; attempts: number } | null;
  jobsSyncedAt: string | null;
  /** O que dá para fazer AGORA (só estado; a permissão é checada nas rotas). */
  actions: LifecycleActions;
  /** Avaliações ainda abertas — o que encerrar/cancelar agora anula. */
  pendingEvaluations: PendingEvaluationsSummary;
}

const iso = (value: unknown): string | null => toDate(value as Date | string | null | undefined)?.toISOString() ?? null;

/** `GET /events/:id/lifecycle` — estado operacional + ações possíveis (base dos controles da Fase 3). */
export const getEventLifecycleInfo = async (eventId: string): Promise<EventLifecycleInfo> => {
  const snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);
  if (!snapshot || snapshot.isDeleted) throw new NotFoundError("Evento não encontrado.");

  const lifecycle = snapshot.lifecycle;
  const extension = lifecycle?.lastExtension;
  const error = lifecycle?.lastTransitionError;

  return {
    status: snapshot.status ?? null,
    isPublished: snapshot.isPublished === true,
    isArchived: snapshot.isArchived === true,
    timezone: DEFAULT_EVENT_TIMEZONE,
    scheduledStartAt: iso(getScheduledStartAt(snapshot)),
    scheduledEndAt: iso(getScheduledEndAt(snapshot)),
    originalEndAt: iso(snapshot.effectiveEndAt),
    extendedEndAt: iso(snapshot.extendedEndAt),
    actualStartAt: iso(snapshot.actualStartAt),
    actualEndAt: iso(snapshot.actualEndAt),
    cancelledAt: iso(lifecycle?.cancelledAt),
    cancelReason: lifecycle?.cancelReason ?? null,
    rankFrozenAt: iso(lifecycle?.rankFrozenAt),
    resultsPublishedAt: iso(lifecycle?.resultsPublishedAt),
    lastExtension: extension
      ? {
          previousEndAt: iso(extension.previousEndAt)!,
          newEndAt: iso(extension.newEndAt)!,
          reason: extension.reason,
          at: iso(extension.at)!,
        }
      : null,
    lastTransitionError: error
      ? { kind: error.kind, message: error.message, at: iso(error.at)!, attempts: error.attempts ?? 1 }
      : null,
    jobsSyncedAt: iso(lifecycle?.jobsSyncedAt),
    actions: describeLifecycleActions(snapshot),
    pendingEvaluations: await EventLifecycleNotifications.summarizePendingEvaluations(eventId),
  };
};

// ─── Lembretes e aviso de "falta pouco" (jobs de notificação, sem mudar o status) ───────────────────────────

/** Lembrete 24h (#7) / 1h (#8). No-op se o evento já não está `upcoming` ou o início mudou desde o agendamento. */
export const sendEventReminder = async (
  eventId: string,
  kind: "24h" | "1h",
  scheduledFor?: string | null,
): Promise<boolean> => {
  const snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);
  if (!snapshot || !isLive(snapshot) || snapshot.status !== "upcoming") return false;
  if (isJobStale(kind === "24h" ? "event-reminder-24h" : "event-reminder-1h", scheduledFor, snapshot)) return false;

  const event = await loadMappedEvent(eventId);
  if (!event) return false;
  await EventLifecycleNotifications.notifyEventReminder(event, kind);
  return true;
};

/** "Falta pouco para acabar" (#10). No-op se o evento não está `in_progress` ou o fim foi prorrogado desde o agendamento. */
export const sendEndingSoonAlert = async (eventId: string, scheduledFor?: string | null): Promise<boolean> => {
  const snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);
  if (!snapshot || !isLive(snapshot) || snapshot.status !== "in_progress") return false;
  if (isJobStale("event-ending-soon", scheduledFor, snapshot)) return false;

  const event = await loadMappedEvent(eventId);
  if (!event) return false;
  await EventLifecycleNotifications.notifyEventEndingSoon(event);
  return true;
};

export const EventTransitionService = {
  startEvent,
  completeEvent,
  cancelEvent,
  reopenCancelledEvent,
  extendEvent,
  publishEventResults,
  unpublishEventResults,
  recordTransitionFailure,
  sendEventReminder,
  sendEndingSoonAlert,
  getEventLifecycleInfo,
};
