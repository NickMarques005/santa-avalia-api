import * as eventCoreRepo from "../repositories/eventCore.repository";
import * as eventMembersRepo from "../repositories/eventMembers.repository";
import * as userRepo from "../../users/repositories/user.repository";
import { objectStorageService } from "@resources/storage/services/objectStorage.service";
import { TEMP_FOLDER } from "@app-types/storage/storagePaths.types";
import { Types } from "mongoose";
import { BadRequestError, ConflictError, NotFoundError } from "@utils/errors";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { AcademicEventDocument } from "@domains/events/models/event.model.types";
import formatEntityId from "@utils/helpers/format/formatEntityId.helper";
import generateEventSlug, {
  extractSlugHash,
} from "@utils/helpers/generate/generateResourceSlug.helper";
import { EventPeriod } from "@app-types/features/period/period.types";
import {
  computeEventEffectiveStartAt,
  computeEventEffectiveEndAt,
  validatePeriodSlotBounds,
} from "../helpers/effectiveEventDates.helper";
import { syncEventSessionsForPeriod } from "@domains/eventSessions/services/eventSessionGeneration.service";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { getSocketIO } from "@resources/socket";
import { emitToRoom } from "@resources/socket/utils/emit";
import { EventInfoUpdatedSocketPayload } from "@app-types/features/event/event.socket.types";
import { normalizeEventSettings } from "../helpers/normalizeEventSettings";
import { normalizePeriodOutput } from "../helpers/normalizePeriodOutput.helper";
import { deepEqual } from "@utils/helpers/compare/deepEqual.helper";
import { isEventClosedStatus } from "@domains/projects/helpers/projectStatus.helper";
import { CreateEventInput, UpdateEventInfoInput } from "../dtos/eventCore.dto";
import { checkAndNotifyMainTaskProgress } from "./eventMainTasks.service";
import { seedEventCreationExtras } from "./eventCreationExtras.service";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";

/**
 * Cria um evento a partir do DTO validado pelo Zod.
 * O userId é automaticamente adicionado como organizer e membro.
 */
export const createEvent = async (userId: string, dto: CreateEventInput) => {
  const user = await userRepo.findUserByUid(userId);
  if (!user) throw new NotFoundError("Usuário não encontrado.");

  const slug = generateEventSlug(dto.name.trim());

  // Constrói objeto de imagem a partir dos campos planos do DTO
  let eventImage: { url: string; imageId: string | null } | null = null;

  if (dto.imageUrl) {
    eventImage = { url: dto.imageUrl, imageId: dto.imageId ?? null };
    if (dto.imageId?.startsWith(`${TEMP_FOLDER}/`)) {
      const moved = await objectStorageService.moveImageFromTemp(
        dto.imageId,
        "event",
      );
      eventImage = { url: moved.newUrl, imageId: moved.newPublicId };
    }
  }

  // Constrói objeto de localização a partir dos campos planos do DTO
  const location =
    dto.locationName || dto.address
      ? {
          name: dto.locationName ?? undefined,
          address: dto.address ?? undefined,
        }
      : null;

  const period = (dto.period as EventPeriod | null | undefined) ?? null;
  validatePeriodSlotBounds(period);

  const toSave: Partial<AcademicEventDocument> & Record<string, unknown> = {
    name: dto.name.trim(),
    slug,
    shortDescription: dto.shortDescription ?? null,
    description: null,
    period: period as any,
    effectiveStartAt: computeEventEffectiveStartAt(period),
    effectiveEndAt: computeEventEffectiveEndAt(period),
    location,
    image: eventImage,
    organizerIds: [user._id],
    memberIds: [user._id],
    settings: normalizeEventSettings(dto.settings) as any,
    isPublished: false,
    status: "draft",
    createdBy: user._id,
  };

  let createdEvent: AcademicEvent | undefined;
  let warnings: string[] = [];
  try {
    const created = await eventCoreRepo.createEvent(toSave);
    await eventMembersRepo.createEventMembership(
      String(created._id),
      user._id as Types.ObjectId,
      "direct_add",
    );
    if (period?.slots?.length) {
      await syncEventSessionsForPeriod(String(created._id), period, userId);
    }
    const event = formatEntityId(created, {
      removeV: true,
      dateToIso: true,
      deep: true,
    }) as AcademicEvent;
    createdEvent = event;
    // o evento já existe: falha ao criar os extras vira aviso, não erro
    warnings = await seedEventCreationExtras(event, user, userId, dto).catch((err) => {
      console.error("(createEvent) Falha ao criar membros/disciplinas/projetos:", err);
      return ["Não foi possível criar membros, disciplinas e projetos do evento."];
    });
  } catch (err: any) {
    if (err?.code === 11000 || err?.code === 11001) {
      throw new ConflictError(
        "Já existe um evento com este identificador. Tente outro nome.",
      );
    }
    throw err;
  }
  return { event: createdEvent!, warnings };
};

/**
 * Atualiza informacoes basicas do evento (name, description, period, location).
 * Regenera o slug se o name mudar.
 * A permissao ja foi verificada pelo middleware requireEventPermission.
 */
export const updateEventInfo = async (
  eventId: string,
  dto: UpdateEventInfoInput,
  userId: string,
) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const currentEvent = await eventCoreRepo.findEventById(eventId);
  if (!currentEvent)
    throw new NotFoundError("Evento não encontrado para atualizar.");
  const currentPlain = currentEvent.toObject() as unknown as Record<
    string,
    unknown
  >;

  const updates: Record<string, unknown> = {};
  // Apenas campos efetivamente diferentes do evento atual entram aqui —
  // usado para decidir, ao final, se há de fato algo a persistir.
  const comparableUpdates: Record<string, unknown> = {};

  if (dto.name !== undefined) {
    const trimmedName = dto.name.trim();
    updates.name = trimmedName;
    comparableUpdates.name = trimmedName;

    const nameChanged = trimmedName !== (currentPlain.name as string);
    if (nameChanged) {
      const existingSlug = currentPlain.slug as string;
      const existingHash = extractSlugHash(existingSlug);
      const newSlug = generateEventSlug(trimmedName, existingHash);

      if (currentPlain.isPublished === true && newSlug !== existingSlug) {
        const history = Array.isArray(currentPlain.slugHistorico)
          ? (currentPlain.slugHistorico as string[])
          : [];
        updates.slugHistorico = [...history, existingSlug];
      }
      updates.slug = newSlug;
    }
  }
  if (dto.shortDescription !== undefined) {
    updates.shortDescription = dto.shortDescription;
    comparableUpdates.shortDescription = dto.shortDescription;
  }
  if (dto.description !== undefined) {
    updates.description = dto.description;
    comparableUpdates.description = dto.description;
  }
  if (dto.period !== undefined) {
    // Depois do fim o período é um fato histórico: mexer nele reescreveria quando o evento aconteceu e bagunçaria
    // sessões, relatórios e a janela das avaliações já feitas. Nome, descrição, imagem e local seguem editáveis.
    if (isEventClosedStatus(currentPlain.status as string)) {
      throw new ConflictError(
        "O período não pode ser alterado depois que o evento foi encerrado ou cancelado.",
        "EVENT_CLOSED",
      );
    }
    if (currentPlain.isPublished === true) {
      throw new ConflictError(
        "Período não pode ser alterado após a publicação do evento — despublique primeiro.",
      );
    }
    const period = dto.period as unknown as EventPeriod | null;
    validatePeriodSlotBounds(period);
    updates.period = period;
    updates.effectiveStartAt = computeEventEffectiveStartAt(period);
    updates.effectiveEndAt = computeEventEffectiveEndAt(period);
    comparableUpdates.period = period;
  }
  if (dto.location !== undefined) {
    updates.location = dto.location;
    comparableUpdates.location = dto.location;
  }

  if (dto.image !== undefined) {
    let newImage: { url: string; imageId: string | null } | null = dto.image
      ? { url: dto.image.url, imageId: dto.image.imageId ?? null }
      : null;
    if (newImage?.imageId?.startsWith(`${TEMP_FOLDER}/`)) {
      const oldImageId = (currentPlain as any)?.image?.imageId ?? null;

      const moved = await objectStorageService.moveImageFromTemp(
        newImage.imageId,
        "event",
      );
      newImage = { url: moved.newUrl, imageId: moved.newPublicId };

      if (oldImageId && oldImageId !== moved.newPublicId) {
        try {
          await objectStorageService.deleteImage(oldImageId);
        } catch (err) {
          console.warn(
            "(updateEventInfo) Falha ao deletar imagem antiga do Cloudinary:",
            err,
          );
        }
      }
    }
    updates.image = newImage;
    comparableUpdates.image = newImage;
  }

  const hasChanges = Object.keys(comparableUpdates).some(
    (key) => !deepEqual(comparableUpdates[key], currentPlain[key]),
  );
  if (!hasChanges) {
    throw new ConflictError(
      "Nenhuma alteração foi detectada nos dados do evento.",
    );
  }

  const updated = await eventCoreRepo.updateEvent(eventId, updates as any);
  if (!updated)
    throw new NotFoundError("Evento não encontrado para atualizar.");

  if (dto.period !== undefined) {
    await syncEventSessionsForPeriod(eventId, dto.period as unknown as EventPeriod | null, userId);
  }

  const mapped = formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;

  // PATCH é confirmação de mudança, não snapshot completo (diferente do
  // GET): se o client mandou period nesse request, devolvemos period.meta
  // exatamente como foi persistido — incluindo campos que ele limpou
  // (null) — em vez de omitir. Omitir aqui deixaria "não editei esse
  // campo" e "limpei esse campo" com a mesma aparência (chave ausente) na
  // resposta, e o mesmo payload alimenta o socket kind:"info": sem isso,
  // quando outro membro limpa um campo, quem está vendo em tempo real não
  // tem como distinguir os dois casos (não existe payload local de
  // fallback pro evento de outra pessoa). Se period não fez parte deste
  // PATCH, mantém o comportamento de GET (omite null).
  mapped.period =
    dto.period !== undefined
      ? mapped.period
      : (normalizePeriodOutput(mapped.period) ?? undefined);

  // EventActivity + emit socket (kind: "info") — best-effort, nunca bloqueia
  // a resposta HTTP (que já é a confirmação para o autor da ação).
  notifyEventInfoUpdated(mapped, userId).catch((err) => {
    console.error(
      "(updateEventInfo) Falha ao registrar activity/emitir socket:",
      err,
    );
  });
  // basic_info (EventMainTask) pode ter virado true com essa edição.
  checkAndNotifyMainTaskProgress(mapped.id, userId);

  return mapped;
};

/**
 * Registra a EventActivity da edição de informações e emite o update na room
 * `event:{id}` da room de socket (kind: "info", broadcast-only).
 */
const notifyEventInfoUpdated = async (event: AcademicEvent, userId: string) => {
  const actingUser = await userRepo.findUserByUid(userId);
  const actor = actingUser ? buildActivityActor(actingUser) : undefined;

  await recordEventActivity({
    eventId: event.id,
    kind: "event-info-updated",
    scope: "event-info",
    message: actor
      ? `${bold(actor.name)} editou as informações do evento ${bold(event.name)}.`
      : `As informações do evento ${bold(event.name)} foram editadas.`,
    entity: {
      type: "event-info",
      label: event.name,
      avatarUrl: event.image?.url ?? null,
    },
    actor,
  });

  const payload: EventInfoUpdatedSocketPayload = {
    kind: "info",
    eventId: event.id,
    updatedAt: event.updatedAt ?? new Date().toISOString(),
    updatedById: actor?.id ?? userId,
    event,
  };
  emitToRoom(getSocketIO(), `event:${event.id}`, "event:update", payload);
};

