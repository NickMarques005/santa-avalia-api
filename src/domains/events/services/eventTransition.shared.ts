import formatEntityId from "@utils/helpers/format/formatEntityId.helper";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import * as userRepo from "@domains/users/repositories/user.repository";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { finalizeEventEvaluations } from "@domains/evaluations/services/evaluation.service";
import { closePublishedEventFormsService } from "@domains/forms/services/form.service";
import { triggerOnEventCompleteSchedulesService } from "@domains/reports/services/reportSchedule.service";
import type { AcademicEvent } from "@app-types/features/event/event.types";
import type { EventActivityKind } from "@app-types/features/activity/activity.types";
import type { EventLifecycleSubType } from "@app-types/features/event/event.socket.types";
import * as eventLifecycleRepo from "../repositories/eventLifecycle.repository";
import * as eventCoreRepo from "../repositories/eventCore.repository";
import { emitEventLifecycleSocket } from "../helpers/emitEventLifecycleSocket.helper";
import { scheduleEventProgress } from "./eventProgress.service";
import { checkAndNotifyMainTaskProgress } from "./eventMainTasks.service";
import { LifecycleEventSnapshot } from "../helpers/eventLifecyclePlan.helper";
import { EventLifecycleNotifications, LifecycleActor } from "./eventLifecycleNotifications.service";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { revokeEventFormDocsEditing } from "@resources/yjs/formYjsDoc";

/**
 * Serviço ÚNICO de transições do ciclo de vida do evento. O job do BullMQ, o reconciliador e os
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
/** O evento encerrou sem congelar os resultados — não há o que publicar. */
export const RESULTS_NOT_FROZEN_CODE = "RESULTS_NOT_FROZEN";
export const RESULTS_ALREADY_PUBLISHED_CODE = "RESULTS_ALREADY_PUBLISHED";
/** Nenhum projeto ranqueado (evento sem nota) — publicar mostraria um resultado vazio. */
export const NO_RESULTS_TO_PUBLISH_CODE = "NO_RESULTS_TO_PUBLISH";
/** Prorrogar mais que isso de uma vez é quase certamente erro de digitação (ex.: ano trocado). */
export const MAX_EXTENSION_MS = 30 * 24 * 60 * 60 * 1000;

export const mapEvent = (doc: unknown): AcademicEvent =>
  formatEntityId(doc as object, { removeV: true, dateToIso: true, deep: true }) as AcademicEvent;

export const loadMappedEvent = async (eventId: string): Promise<AcademicEvent | null> => {
  const doc = await eventCoreRepo.findEventById(eventId);
  return doc ? mapEvent(doc) : null;
};

/** Best-effort: registra e segue — efeito colateral nunca pode falhar/repetir a transição já persistida. */
export const safely = async (label: string, fn: () => Promise<unknown> | unknown) => {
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

export const resolveActor = async (actorUid?: string | null): Promise<ResolvedActor> => {
  if (!actorUid) return {};
  const [user, oid] = await Promise.all([userRepo.findUserByUid(actorUid), resolveUserObjectId(actorUid)]);
  const actor = user ? buildActivityActor(user) : undefined;
  return {
    actor,
    notifyActor: actor ? { id: actor.id, name: actor.name, avatarUrl: actor.avatarUrl ?? undefined } : undefined,
    excludeUserId: oid ? String(oid) : null,
  };
};

export const recordLifecycleActivity = (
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
const SUBTYPES_WITH_EVENT_UPDATE: EventLifecycleSubType[] = ["started", "closed", "cancelled"];

export const emitSocket = (event: AcademicEvent, subType: EventLifecycleSubType, actor?: ResolvedActor["actor"]) => {
  emitEventLifecycleSocket(event, subType, actor?.id ?? "system");
  if (SUBTYPES_WITH_EVENT_UPDATE.includes(subType)) scheduleEventProgress(event.id);
};

/** Evento "vivo" para o agendador: publicado, não arquivado, não removido. */
export const isLive = (s: LifecycleEventSnapshot) => s.isPublished === true && s.isArchived !== true && s.isDeleted !== true;

// ─── Encerramento ──────────────────────────────────────────────────────────────────────────────────────

/**
 * Passos que rodam ANTES de marcar `completed`, em ordem, todos idempotentes. Os resultados NÃO entram aqui: com
 * o evento ainda `in_progress` um envio de última hora (entre o passo e a virada) escaparia — o congelamento é o
 * passo pós-virada `freezeEventResults` (abaixo). "Travar" as avaliações é a guarda do evento (`completed` ⇒ 409 em
 * autosave/envio/lock — `getEvaluationEventBlock`) + o `not_evaluated` do primeiro passo; `lockedAt` é só do bloqueio
 * manual do organizador.
 */
export const COMPLETE_PRE_STEPS: { name: string; run: (eventId: string) => Promise<unknown> }[] = [
  { name: "finalizar avaliações", run: (eventId) => finalizeEventEvaluations(eventId) },
  { name: "encerrar formulários", run: (eventId) => closePublishedEventFormsService(eventId) },
];

/** Efeitos finais: só quem reivindica o marcador dispara relatórios (`on_event_complete`), activity, socket e avisos. */
export const runEndEffects = async (eventId: string, opts: TransitionOptions) => {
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
