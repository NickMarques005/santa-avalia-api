import * as eventLifecycleRepo from "../repositories/eventLifecycle.repository";
import * as eventCoreRepo from "../repositories/eventCore.repository";
import * as eventMembersRepo from "../repositories/eventMembers.repository";
import * as userRepo from "../../users/repositories/user.repository";
import * as disciplineRepo from "../../discipline/repositories/discipline.repository";
import { objectStorageService } from "@resources/storage/services/objectStorage.service";
import { Types } from "mongoose";
import { BadRequestError, ConflictError, NotFoundError } from "@utils/errors";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { AcademicEventDocument } from "@app-types/models/event.model.types";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import generateEventSlug from "@utils/helpers/generate/generateResourceSlug.helper";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { getSocketIO } from "@resources/socket";
import { emitToRoom } from "@resources/socket/utils/emit";
import {
  EventLifecycleSocketPayload,
  EventLifecycleSubType,
} from "@app-types/features/event/event.socket.types";
import { checkAndNotifyMainTaskProgress } from "./eventMainTasks.service";
import { EventActivityKind } from "@app-types/features/activity/activity.types";
import { CreateEventResponse } from "../dtos/eventCore.dto";
import {
  cancelEventLifecycleJobs,
  scheduleEventEndJob,
  scheduleEventStartJob,
} from "@resources/queues/workers/system/eventScheduleLifecycle/eventScheduleLifecycle.job";

const EVENT_LIFECYCLE_ACTIVITY: Record<
  EventLifecycleSubType,
  {
    kind: EventActivityKind;
    actorMessage: (actorName: string, eventName: string) => string;
    fallbackMessage: (eventName: string) => string;
  }
> = {
  archived: {
    kind: "event-archived",
    actorMessage: (actorName, eventName) =>
      `${actorName} arquivou o evento "${eventName}".`,
    fallbackMessage: (eventName) => `O evento "${eventName}" foi arquivado.`,
  },
  unarchived: {
    kind: "event-unarchived",
    actorMessage: (actorName, eventName) =>
      `${actorName} desarquivou o evento "${eventName}".`,
    fallbackMessage: (eventName) => `O evento "${eventName}" foi desarquivado.`,
  },
  deleted: {
    kind: "event-deleted",
    actorMessage: (actorName, eventName) =>
      `${actorName} excluiu o evento "${eventName}".`,
    fallbackMessage: (eventName) => `O evento "${eventName}" foi excluído.`,
  },
  published: {
    kind: "event-published",
    actorMessage: (actorName, eventName) =>
      `${actorName} publicou o evento "${eventName}".`,
    fallbackMessage: (eventName) => `O evento "${eventName}" foi publicado.`,
  },
  unpublished: {
    kind: "event-unpublished",
    actorMessage: (actorName, eventName) =>
      `${actorName} despublicou o evento "${eventName}".`,
    fallbackMessage: (eventName) => `O evento "${eventName}" foi despublicado.`,
  },
};

/**
 * Registra a EventActivity e emite `kind: "lifecycle"` na room do evento para
 * transições de estado (arquivar/desarquivar/excluir — RDN 1.2).
 */
const notifyEventLifecycleChange = async (
  event: AcademicEvent,
  userId: string,
  subType: EventLifecycleSubType,
  kindOverride?: EventActivityKind,
) => {
  const actingUser = await userRepo.findUserByUid(userId);
  const actor = actingUser ? buildActivityActor(actingUser) : undefined;
  const meta = EVENT_LIFECYCLE_ACTIVITY[subType];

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

  const payload: EventLifecycleSocketPayload = {
    kind: "lifecycle",
    subType,
    eventId: event.id,
    updatedAt: event.updatedAt ?? new Date().toISOString(),
    updatedById: actor?.id ?? userId,
    ...(subType === "deleted" ? {} : { event }),
  };
  emitToRoom(getSocketIO(), `event:${event.id}`, "event:update", payload);
};

/**
 * Arquiva o evento (reversível — RDN 1.2). Requer canEditEvent, já verificado
 * pelo middleware. Idempotente: 409 se já estava arquivado.
 */
export const archiveEvent = async (eventId: string, userId: string) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const user = await userRepo.findUserByUid(userId);
  const updated = await eventLifecycleRepo.archiveEvent(
    eventId,
    user?._id as Types.ObjectId | undefined,
  );
  if (!updated) throw new ConflictError("Evento já está arquivado.");

  const mapped = formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;

  notifyEventLifecycleChange(mapped, userId, "archived").catch((err) => {
    console.error(
      "(archiveEvent) Falha ao registrar activity/emitir socket:",
      err,
    );
  });

  return mapped;
};

/**
 * Desarquiva o evento — ação não-destrutiva, sem confirmação pesada no
 * frontend (RDN 1.2). Idempotente: 409 se já não estava arquivado.
 */
export const unarchiveEvent = async (eventId: string, userId: string) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const updated = await eventLifecycleRepo.unarchiveEvent(eventId);
  if (!updated) throw new ConflictError("Evento não está arquivado.");

  const mapped = formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;

  notifyEventLifecycleChange(mapped, userId, "unarchived").catch((err) => {
    console.error(
      "(unarchiveEvent) Falha ao registrar activity/emitir socket:",
      err,
    );
  });

  return mapped;
};

/**
 * Publica o evento (RDN 3.5, Fase 6a) — exige `period` válido com
 * `effectiveStartAt/EndAt` computados. Efeito colateral: o evento ganha os
 * jobs delayed `event-start`/`event-end`. Como `period` fica travado após a
 * publicação (ver `updateEventInfo`), os jobs só são criados uma vez.
 */
export const publishEvent = async (eventId: string, userId: string) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const event = await eventCoreRepo.findEventById(eventId);
  if (!event) throw new NotFoundError("Evento não encontrado.");
  if (!event.period || !event.effectiveStartAt || !event.effectiveEndAt) {
    throw new BadRequestError(
      "Evento precisa de um período válido para ser publicado.",
    );
  }

  const updated = await eventLifecycleRepo.publishEvent(eventId);
  if (!updated) throw new ConflictError("Evento já está publicado.");

  try {
    await Promise.all([
      scheduleEventStartJob(eventId, updated.effectiveStartAt as Date),
      scheduleEventEndJob(eventId, updated.effectiveEndAt as Date),
    ]);
  } catch (err) {
    // Best-effort: a publicação já foi persistida — não reverte, só loga.
    // Idealmente teria reconciliação de jobs órfãos, fora de escopo aqui.
    console.error("(publishEvent) Falha ao agendar jobs de ciclo de vida:", err);
  }

  const mapped = formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;

  notifyEventLifecycleChange(mapped, userId, "published").catch((err) => {
    console.error(
      "(publishEvent) Falha ao registrar activity/emitir socket:",
      err,
    );
  });
  // published (EventMainTask) virou true com essa publicação.
  checkAndNotifyMainTaskProgress(mapped.id, userId);

  return mapped;
};

/**
 * Despublica o evento. Checagem de "sessões em andamento" foi removida
 * junto com o sistema antigo de Occurrence — bloqueio equivalente por
 * Evaluation em andamento é escopo de Tarefa 4, não implementado ainda.
 */
export const unpublishEvent = async (eventId: string, userId: string) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const event = await eventCoreRepo.findEventById(eventId);
  if (!event) throw new NotFoundError("Evento não encontrado.");

  return unpublishEventInternal(eventId, userId, "unpublished");
};

/**
 * Despublica ignorando a checagem de sessões em andamento/concluídas — ação
 * de risco elevado, só organizer/admin (garantido pelo middleware de rota,
 * não `canPublish`). Sempre grava EventActivity com kind próprio.
 */
export const emergencyUnpublishEvent = async (eventId: string, userId: string) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const event = await eventCoreRepo.findEventById(eventId);
  if (!event) throw new NotFoundError("Evento não encontrado.");

  return unpublishEventInternal(eventId, userId, "unpublished", "event-emergency-unpublished");
};

const unpublishEventInternal = async (
  eventId: string,
  userId: string,
  subType: EventLifecycleSubType,
  kindOverride?: EventActivityKind,
) => {
  const updated = await eventLifecycleRepo.unpublishEvent(eventId);
  if (!updated) throw new ConflictError("Evento não está publicado.");

  await cancelEventLifecycleJobs(eventId);

  const mapped = formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;

  notifyEventLifecycleChange(mapped, userId, subType, kindOverride).catch((err) => {
    console.error(
      "(unpublishEvent) Falha ao registrar activity/emitir socket:",
      err,
    );
  });

  return mapped;
};

/**
 * Soft delete do evento via lifecycle plugin.
 * A permissao ja foi verificada pelo middleware requireOrganizer.
 */
export const deleteEvent = async (eventId: string, userId: string) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const user = await userRepo.findUserByUid(userId);
  const deleted = await eventLifecycleRepo.softDeleteEvent(
    eventId,
    user?._id as Types.ObjectId | undefined,
  );
  if (!deleted) throw new NotFoundError("Evento não encontrado para remover.");

  // Imagem não é deletada no soft delete — só quando o admin excluir de vez
  // via adminEventManagement (a implementar), junto com o hard delete.

  const mapped = formatEntityId(deleted, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;

  notifyEventLifecycleChange(mapped, userId, "deleted").catch((err) => {
    console.error(
      "(deleteEvent) Falha ao registrar activity/emitir socket:",
      err,
    );
  });

  return deleted;
};

/**
 * Duplica a estrutura administrativa do evento (info básica, settings,
 * disciplinas) sem carregar dados de execução — RDN 1.2. Projetos,
 * formulários, membros, horários, avaliações e activity nunca são copiados.
 * Evento novo sempre nasce em "draft", sem period, só com o autor como
 * organizer/membro.
 */
export const duplicateEvent = async (
  eventId: string,
  userId: string,
): Promise<CreateEventResponse> => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const user = await userRepo.findUserByUid(userId);
  if (!user) throw new NotFoundError("Usuário não encontrado.");

  const source = await eventCoreRepo.findEventById(eventId);
  if (!source) throw new NotFoundError("Evento não encontrado.");
  const sourceAny = source as any;

  const newName = `${sourceAny.name} (cópia)`.slice(0, 120);
  const slug = generateEventSlug(newName);

  // Duplica o asset no storage — nunca reaproveita o mesmo imageId, senão
  // um soft-delete do evento original (que deleta a imagem) quebraria a cópia.
  let duplicatedImage: { url: string; imageId: string | null } | null = null;
  if (sourceAny.image?.imageId) {
    try {
      const copied = await objectStorageService.duplicateImage(
        sourceAny.image.imageId,
        "event",
      );
      duplicatedImage = { url: copied.url, imageId: copied.imageId };
    } catch (err) {
      console.warn(
        "(duplicateEvent) Falha ao duplicar imagem no storage:",
        err,
      );
    }
  }

  const toSave: Partial<AcademicEventDocument> & Record<string, unknown> = {
    name: newName,
    slug,
    shortDescription: sourceAny.shortDescription ?? null,
    description: sourceAny.description ?? null,
    // Período nunca é herdado — evita datas passadas/conflitantes (RDN 1.2).
    period: null,
    effectiveStartAt: null,
    effectiveEndAt: null,
    location: sourceAny.location ?? null,
    image: duplicatedImage,
    organizerIds: [user._id],
    memberIds: [user._id],
    disciplineIds: [],
    projectIds: [],
    settings: JSON.parse(JSON.stringify(sourceAny.settings ?? {})),
    isPublished: false,
    isFeatured: false,
    status: "draft",
    createdBy: user._id,
  };

  let created;
  try {
    created = await eventCoreRepo.createEvent(toSave);
  } catch (err: any) {
    if (err?.code === 11000 || err?.code === 11001) {
      throw new ConflictError(
        "Já existe um evento com este identificador. Tente outro nome.",
      );
    }
    throw err;
  }

  await eventMembersRepo.createEventMembership(
    String(created._id),
    user._id as Types.ObjectId,
    "direct_add",
  );

  // Disciplinas são categorias reutilizáveis, não dados de execução — únicas
  // entidades relacionadas que o RDN pede pra duplicar de fato (não referenciar).
  const sourceDisciplines = await disciplineRepo.findDisciplines({
    eventId,
    limit: 1000,
  });
  if (sourceDisciplines.length > 0) {
    const newDisciplines = await Promise.all(
      sourceDisciplines.map((d: any) =>
        disciplineRepo.createDiscipline({
          name: d.name,
          description: d.description ?? "",
          image: d.image ?? null,
          eventId: String(created._id),
          createdBy: user._id as Types.ObjectId,
        }),
      ),
    );
    await eventCoreRepo.updateEvent(created._id, {
      disciplineIds: newDisciplines.map((d) => d._id) as any,
    } as any);
  }

  return {
    id: String(created._id),
    name: created.name,
    slug: created.slug!,
  };
};
