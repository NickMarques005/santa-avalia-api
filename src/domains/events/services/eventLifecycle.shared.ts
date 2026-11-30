import * as userRepo from "../../users/repositories/user.repository";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { EventLifecycleSubType, EventPublishSchedule } from "@app-types/features/event/event.socket.types";
import { EventActivityKind } from "@app-types/features/activity/activity.types";
import { cancelEventLifecycleJobs } from "@resources/queues/workers/system/eventScheduleLifecycle/eventScheduleLifecycle.job";
import { emitEventLifecycleSocket } from "../helpers/emitEventLifecycleSocket.helper";
import { NotificationService } from "@domains/notifications/services/notification.service";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";

/** Código devolvido quando publicar é recusado por pendências (o front abre o diálogo de pendências). */
export const EVENT_NOT_READY_CODE = "EVENT_NOT_READY";
/** Código devolvido quando despublicar é recusado por haver avaliações em andamento/concluídas. */
export const EVENT_HAS_EVALUATIONS_CODE = "EVENT_HAS_EVALUATIONS";

const EVENT_LIFECYCLE_ACTIVITY: Partial<
  Record<
    EventLifecycleSubType,
    {
      kind: EventActivityKind;
      actorMessage: (actorName: string, eventName: string) => string;
      fallbackMessage: (eventName: string) => string;
    }
  >
> = {
  archived: {
    kind: "event-archived",
    actorMessage: (actorName, eventName) =>
      `${bold(actorName)} arquivou o evento ${bold(eventName)}.`,
    fallbackMessage: (eventName) => `O evento ${bold(eventName)} foi arquivado.`,
  },
  unarchived: {
    kind: "event-unarchived",
    actorMessage: (actorName, eventName) =>
      `${bold(actorName)} desarquivou o evento ${bold(eventName)}.`,
    fallbackMessage: (eventName) => `O evento ${bold(eventName)} foi desarquivado.`,
  },
  deleted: {
    kind: "event-deleted",
    actorMessage: (actorName, eventName) =>
      `${bold(actorName)} excluiu o evento ${bold(eventName)}.`,
    fallbackMessage: (eventName) => `O evento ${bold(eventName)} foi excluído.`,
  },
  published: {
    kind: "event-published",
    actorMessage: (actorName, eventName) =>
      `${bold(actorName)} publicou o evento ${bold(eventName)}.`,
    fallbackMessage: (eventName) => `O evento ${bold(eventName)} foi publicado.`,
  },
  unpublished: {
    kind: "event-unpublished",
    actorMessage: (actorName, eventName) =>
      `${bold(actorName)} despublicou o evento ${bold(eventName)}.`,
    fallbackMessage: (eventName) => `O evento ${bold(eventName)} foi despublicado.`,
  },
};

/**
 * Registra a EventActivity e emite `kind: "lifecycle"` na room do evento para
 * transições de estado.
 */
export const notifyEventLifecycleChange = async (
  event: AcademicEvent,
  userId: string,
  subType: EventLifecycleSubType,
  kindOverride?: EventActivityKind,
  extra?: { schedule?: EventPublishSchedule },
) => {
  const actingUser = await userRepo.findUserByUid(userId);
  const actor = actingUser ? buildActivityActor(actingUser) : undefined;
  const meta = EVENT_LIFECYCLE_ACTIVITY[subType];

  // Subtypes sem entrada aqui (started/completed/…) são transições do agendador: emitem socket mas
  // o registro de EventActivity delas entra junto com o EventTransitionService.
  if (meta) {
    await recordEventActivity({
      eventId: event.id,
      kind: kindOverride ?? meta.kind,
      scope: "event-info",
      message: actor
        ? meta.actorMessage(actor.name, event.name)
        : meta.fallbackMessage(event.name),
      entity: {
        type: "event-info",
        label: event.name,
        avatarUrl: event.image?.url ?? null,
      },
      actor,
    });
  }

  emitEventLifecycleSocket(event, subType, actor?.id ?? userId, extra);
};

/**
 * Remove os jobs do evento sem nunca falhar a ação do usuário: o estado já mudou e todo processador reconfere
 * o Mongo antes de agir (job que sobrar vira no-op). Usado em arquivar/excluir.
 */
export const cancelJobsBestEffort = async (eventId: string, action: string) => {
  try {
    await cancelEventLifecycleJobs(eventId);
  } catch (err) {
    console.error(`(${action}) Falha ao cancelar jobs de ciclo de vida:`, err);
  }
};

/**
 * Avisa os membros do evento (menos quem executou a ação) — notificações #6 (publicado, só in-app) e
 * #12 (despublicado, P0 in-app + push). Os canais reais saem da política + preferências de cada
 * destinatário no processador de notificações; aqui só se escolhe o gatilho. `dedupeKey` inclui o
 * instante da ação para que publicar → despublicar → publicar de novo notifique de novo, mas um retry
 * do mesmo request não duplique.
 */
export const notifyMembersOfLifecycleChange = async (
  event: AcademicEvent,
  actorUid: string,
  opts: {
    trigger: "event_published" | "event_schedule_changed";
    subType: "published" | "unpublished";
    title: string;
    message: string;
    dedupeKey: string;
  },
) => {
  const [actorOid, actingUser] = await Promise.all([
    resolveUserObjectId(actorUid),
    userRepo.findUserByUid(actorUid),
  ]);
  const actor = actingUser ? buildActivityActor(actingUser) : undefined;
  const recipients = (event.memberIds ?? [])
    .map(String)
    .filter((memberId) => memberId !== String(actorOid ?? ""));

  await Promise.allSettled(
    recipients.map((memberId) =>
      NotificationService.dispatchNotification({
        userId: memberId,
        title: opts.title,
        message: opts.message,
        type: "event",
        trigger: opts.trigger,
        subType: opts.subType,
        dedupeKey: opts.dedupeKey,
        content: {
          eventId: event.id,
          eventName: event.name,
          eventDate: event.effectiveStartAt ?? undefined,
          actor: actor
            ? { id: actor.id, name: actor.name, avatarUrl: actor.avatarUrl ?? undefined }
            : undefined,
        },
      }),
    ),
  );
};
