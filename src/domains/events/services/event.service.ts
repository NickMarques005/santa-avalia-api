import * as eventRepo from "../repositories/event.repository";
import * as userRepo from "../../users/repositories/user.repository";
import * as projectRepo from "../../projects/repositories/project.repository";
import * as disciplineRepo from "../../discipline/repositories/discipline.repository";
import { processImageService } from "@resources/cloudinary/services/processImageService";
import { TEMP_FOLDER } from "@app-types/storage/storagePaths.types";
import { Types } from "mongoose";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "@utils/errors";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { toObjectIdArray } from "@utils/helpers/convert/convertEntityIds.helpers";
import { AcademicEventDocument } from "@app-types/models/event.model.types";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import generateEventSlug from "@utils/helpers/generate/generateResourceSlug.helper";
import { resolveUserToObjectId } from "@domains/users/helpers/resolveUserIdentifiers.helper";
import { buildUserIdentifiersFromUserDoc } from "@domains/users/helpers/buildUserIdentifiersFromUserDoc";
import {
  AvailableEventsQueryOpts,
  EventQueryOpts,
  MyEventsQueryOpts,
} from "../types/event.query.types";
import { EventStatus } from "@app-types/features/event/event.structure.types";
import {
  CreateEventInput,
  UpdateEventInfoInput,
  UpdateEventSettingsInput,
  EventViewResponse,
} from "../dtos/event.dto";
import {
  mapToAppEventItem,
  mapToCalendarEventItem,
  mapToFeaturedEventItem,
  mapToMyEventItem,
} from "../helpers/eventItemMapper.helper";
import { EVENT_ROLE_PERMISSIONS } from "@app-types/features/event/event.permissions.types";
import { NotificationService } from "@domains/notifications/services/notification.service";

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
    console.log("(createEvent) dto.imageId recebido:", dto.imageId);
    console.log("(createEvent) TEMP_FOLDER:", TEMP_FOLDER);
    console.log(
      "(createEvent) startsWith check:",
      dto.imageId?.startsWith(`${TEMP_FOLDER}/`),
    );
    eventImage = { url: dto.imageUrl, imageId: dto.imageId ?? null };
    if (dto.imageId?.startsWith(`${TEMP_FOLDER}/`)) {
      const moved = await processImageService.moveImageFromTemp(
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

  const toSave: Partial<AcademicEventDocument> & Record<string, unknown> = {
    name: dto.name.trim(),
    slug,
    shortDescription: dto.shortDescription ?? null,
    description: null,
    period: (dto.period as any) ?? null,
    location,
    image: eventImage,
    organizerIds: [user._id],
    memberIds: [user._id],
    settings: (dto.settings as any) ?? {},
    isPublished: false,
    status: "draft",
    createdBy: user._id,
  };

  try {
    const created = await eventRepo.createEvent(toSave);
    return formatEntityId(created, {
      removeV: true,
      dateToIso: true,
      deep: true,
    }) as AcademicEvent;
  } catch (err: any) {
    if (err?.code === 11000 || err?.code === 11001) {
      throw new ConflictError(
        "Já existe um evento com este identificador. Tente outro nome.",
      );
    }
    throw err;
  }
};

/**
 * Atualiza informacoes basicas do evento (name, description, period, location).
 * Regenera o slug se o name mudar.
 * A permissao ja foi verificada pelo middleware requireEventPermission.
 */
export const updateEventInfo = async (
  eventId: string,
  dto: UpdateEventInfoInput,
) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const updates: Record<string, unknown> = {};
  if (dto.name !== undefined) {
    updates.name = dto.name.trim();
    updates.slug = generateEventSlug(dto.name.trim());
  }
  if (dto.shortDescription !== undefined)
    updates.shortDescription = dto.shortDescription;
  if (dto.description !== undefined) updates.description = dto.description;
  if (dto.period !== undefined) updates.period = dto.period;
  if (dto.location !== undefined) updates.location = dto.location;

  if (dto.image !== undefined) {
    let newImage: { url: string; imageId: string | null } | null = dto.image
      ? { url: dto.image.url, imageId: dto.image.imageId ?? null }
      : null;
    if (newImage?.imageId?.startsWith(`${TEMP_FOLDER}/`)) {
      const currentEvent = await eventRepo.findEventById(eventId);
      const oldImageId = (currentEvent as any)?.image?.imageId ?? null;

      const moved = await processImageService.moveImageFromTemp(
        newImage.imageId,
        "event",
      );
      newImage = { url: moved.newUrl, imageId: moved.newPublicId };

      if (oldImageId && oldImageId !== moved.newPublicId) {
        try {
          await processImageService.deleteImage(oldImageId);
        } catch (err) {
          console.warn(
            "(updateEventInfo) Falha ao deletar imagem antiga do Cloudinary:",
            err,
          );
        }
      }
    }
    updates.image = newImage;
  }

  const updated = await eventRepo.updateEvent(eventId, updates as any);
  if (!updated)
    throw new NotFoundError("Evento não encontrado para atualizar.");

  return formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;
};

/**
 * Atualiza as configuracoes do evento com deep merge.
 * A permissao ja foi verificada pelo middleware requireEventPermission('canManageSettings').
 */
export const updateEventSettings = async (
  eventId: string,
  dto: UpdateEventSettingsInput,
) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  // Valida que todas as permission keys no campo roles sao validas
  if (dto.roles) {
    for (const perms of Object.values(dto.roles)) {
      for (const key of Object.keys(perms ?? {})) {
        if (!EVENT_ROLE_PERMISSIONS.includes(key as any)) {
          throw new BadRequestError(`Chave de permissão inválida: ${key}`);
        }
      }
    }
  }

  const event = await eventRepo.findEventById(eventId);
  if (!event) throw new NotFoundError("Evento não encontrado.");

  const currentSettings = (event as any).settings ?? {};
  const mergedSettings = deepMerge(currentSettings, dto);

  const updated = await eventRepo.updateEvent(eventId, {
    settings: mergedSettings,
  } as any);
  if (!updated)
    throw new NotFoundError("Evento não encontrado para atualizar.");

  return formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;
};

function deepMerge(
  target: Record<string, any>,
  source: Record<string, any>,
): Record<string, any> {
  const result = { ...target };
  for (const key of Object.keys(source)) {
    const sv = source[key];
    const tv = target[key];
    if (
      sv !== null &&
      typeof sv === "object" &&
      !Array.isArray(sv) &&
      typeof tv === "object" &&
      tv !== null &&
      !Array.isArray(tv)
    ) {
      result[key] = deepMerge(tv, sv);
    } else {
      result[key] = sv;
    }
  }
  return result;
}

/**
 * Cria um novo evento (validações mínimas + normalizações)
 */
export const createNewEvent = async (
  payload: Partial<AcademicEvent> & { organizerId: string },
) => {
  if (!payload) throw new BadRequestError("Payload inválido.");

  const organizerToCreateEvent = await userRepo.findUserByUid(
    payload.organizerId,
  );
  if (!organizerToCreateEvent)
    throw new NotFoundError("Organizador para criar evento não encontrado.");

  // name obrigatório e não vazio
  if (!payload.name || String(payload.name).trim().length === 0)
    throw new BadRequestError("Nome do evento é obrigatório.");

  // organizerIds obrigatório (array com pelo menos 1 id)
  if (
    !Array.isArray(payload.organizerIds) ||
    payload.organizerIds.length === 0
  ) {
    throw new BadRequestError(
      "É preciso conter pelo menos 1 organizador para criar um novo evento.",
    );
  }

  // Normaliza name e cria nameNormalized (para índice único)
  const rawName = String(payload.name).trim();
  payload.name = rawName;
  const slug = generateEventSlug(rawName);

  // ------------------------------------------------------------
  // Resolve organizerIds => ObjectId[]
  // política:
  //  - se string parece ObjectId -> usa
  //  - else tenta findUserByUid
  //  - else tenta findUserByUsername
  //  - else erro (BadRequest)
  // ------------------------------------------------------------
  const resolveUserToObjectId = async (s: string): Promise<Types.ObjectId> => {
    const str = String(s || "").trim();
    if (!str) throw new BadRequestError("Identificador de usuário vazio.");

    // se for ObjectId válido, usa direto
    if (Types.ObjectId.isValid(str)) return new Types.ObjectId(str);

    // tenta por uid
    const byUid = await userRepo.findUserByUid(str);
    if (byUid && (byUid as any)._id) return (byUid as any)._id;

    // tenta por username
    const byUsername = await userRepo.findUserByUsername(str);
    if (byUsername && (byUsername as any)._id) return (byUsername as any)._id;

    // não conseguiu resolver
    throw new BadRequestError(
      `Identificador de usuário não encontrado/resolvido: ${str}`,
    );
  };

  // Organizers
  const organizerInputs = payload.organizerIds
    .map((x) => String(x).trim())
    .filter(Boolean);
  const organizerObjectIds: Types.ObjectId[] = [];
  for (const s of organizerInputs) {
    const oid = await resolveUserToObjectId(s);
    organizerObjectIds.push(oid);
  }

  // Members: se vierem, resolvemos também; senão inicializamos com organizadores
  const memberInputs = Array.isArray(payload.memberIds)
    ? payload.memberIds.map((x) => String(x).trim()).filter(Boolean)
    : [];

  const memberObjectIdSet = new Set<string>();
  // já garante que organizadores estarão como membros
  for (const o of organizerObjectIds) memberObjectIdSet.add(String(o));

  for (const s of memberInputs) {
    if (!s) continue;
    // se string já corresponde a um organizer ObjectId, aproveita
    if (Types.ObjectId.isValid(s)) {
      memberObjectIdSet.add(String(new Types.ObjectId(s)));
      continue;
    }
    // tenta resolver por uid/username
    const userByUid = await userRepo.findUserByUid(s);
    if (userByUid && userByUid._id) {
      memberObjectIdSet.add(String(userByUid._id));
      continue;
    }
    const byUsername = await userRepo.findUserByUsername(s);
    if (byUsername && (byUsername as any)._id) {
      memberObjectIdSet.add(String((byUsername as any)._id));
      continue;
    }
    // fallback: se não resolveu e não é ObjectId -> erro
    throw new BadRequestError(
      `Identificador de membro não encontrado/resolvido: ${s}`,
    );
  }

  const finalMemberObjectIds = Array.from(memberObjectIdSet).map(
    (x) => new Types.ObjectId(x),
  );

  // ------------------------------------------------------------
  // disciplineIds / projectIds: converter strings p/ ObjectId (com helper)
  // ------------------------------------------------------------
  const disciplineInput = Array.isArray(payload.disciplineIds)
    ? payload.disciplineIds.map((x) => String(x).trim()).filter(Boolean)
    : [];
  const projectInput = Array.isArray(payload.projectIds)
    ? payload.projectIds.map((x) => String(x).trim()).filter(Boolean)
    : [];

  const { objectIds: disciplineObjectIds, invalid: invalidDisc } =
    toObjectIdArray(disciplineInput);
  const { objectIds: projectObjectIds, invalid: invalidProj } =
    toObjectIdArray(projectInput);

  const invalids = [...invalidDisc, ...invalidProj];
  if (invalids.length > 0) {
    throw new BadRequestError(
      `Identificadores inválidos para discipline/project: ${invalids.join(
        ", ",
      )}`,
    );
  }

  // ------------------------------------------------------------
  // Monta payload
  // ------------------------------------------------------------
  const toSave: Partial<AcademicEventDocument> & Record<string, any> = {
    name: payload.name!,
    slug: slug,
    shortDescription: payload.shortDescription ?? null,
    description: payload.description ?? null,
    period: payload.period ?? null,
    location: payload.location ?? null,
    image: payload.image ?? null,
    organizerIds: organizerObjectIds,
    memberIds: finalMemberObjectIds,
    disciplineIds: disciplineObjectIds,
    projectIds: projectObjectIds,
    settings: payload.settings ?? {},
    isPublished: Boolean(payload.isPublished),
    status: (payload as any).status ?? "draft",
    createdBy: organizerToCreateEvent._id,
  };

  // tenta salvar
  try {
    const createdDoc = await eventRepo.createEvent(toSave); // retorna documento mongoose
    // converte para AcademicEvent, pronto para frontend
    const createdPlain = formatEntityId(createdDoc, {
      removeV: true,
      dateToIso: true,
      deep: true,
    }) as AcademicEvent;
    return createdPlain;
  } catch (err: any) {
    console.error(err);
    // duplicate key (Mongo) -> E11000
    if (err && (err.code === 11000 || err.code === 11001)) {
      const keyValue = err.keyValue || {};
      const dupKeys = Object.keys(keyValue);

      // prioridade de mensagem
      if (dupKeys.includes("slug")) {
        throw new ConflictError(
          "Já existe um evento com este identificador (slug). Tente outro nome.",
        );
      }
      if (dupKeys.includes("nameNormalized")) {
        throw new ConflictError(
          "Já existe um evento com este nome. Por favor, escolha outro nome.",
        );
      }

      // fallback para qualquer outra chave
      const dupField = dupKeys.length > 0 ? dupKeys[0] : "valor duplicado";
      throw new ConflictError(
        `Conflito: já existe um recurso com ${dupField}.`,
      );
    }
    throw err;
  }
};

/** Lista paginada de eventos por username (faz lookup do usuário e busca events) */
export const getEventsByUsernamePaginated = async (
  username: string,
  page = 1,
  limit = 10,
  opts?: MyEventsQueryOpts,
) => {
  const empty = { events: [], total: 0, page, limit, totalPages: 0, counts: undefined };
  if (!username || username.trim().length === 0) return empty;
  const user = await userRepo.findUserByUsername(username);
  if (!user) return empty;
  const identifiers = buildUserIdentifiersFromUserDoc(user);
  if (identifiers.length === 0) return empty;

  const { isPublished: _p, statuses: _s, ...baseOpts } = opts ?? {};

  const [result, countAll, countInProgress, countUpcoming, countCompleted, countDraft] =
    await Promise.all([
      eventRepo.findEventsByUserIdentifiersPaginated(identifiers, page, limit, opts),
      eventRepo.countEventsByUserIdentifiers(identifiers, baseOpts),
      eventRepo.countEventsByUserIdentifiers(identifiers, { ...baseOpts, statuses: ["in_progress"] as EventStatus[] }),
      eventRepo.countEventsByUserIdentifiers(identifiers, { ...baseOpts, statuses: ["upcoming"] as EventStatus[] }),
      eventRepo.countEventsByUserIdentifiers(identifiers, { ...baseOpts, statuses: ["completed"] as EventStatus[] }),
      eventRepo.countEventsByUserIdentifiers(identifiers, { ...baseOpts, isPublished: false }),
    ]);

  const counts = {
    all: countAll,
    in_progress: countInProgress,
    upcoming: countUpcoming,
    completed: countCompleted,
    draft: countDraft,
  };

  return { ...result, counts };
};

/** Lista paginada de eventos do usuário autenticado mapeados para MyEventItemResponse */
export const getUserEventsPaginated = async (
  uid: string,
  page = 1,
  limit = 10,
  opts?: MyEventsQueryOpts,
) => {
  const empty = { events: [], total: 0, page, limit, totalPages: 0, counts: undefined };
  if (!uid?.trim()) return empty;

  const user = await userRepo.findUserByUid(uid);
  if (!user) return empty;

  const userObjectId = user._id as Types.ObjectId;
  const userRole = (user as any).role as string | undefined;

  const { isPublished: _p, statuses: _s, ...baseOpts } = opts ?? {};

  const [result, countAll, countInProgress, countUpcoming, countCompleted, countDraft] =
    await Promise.all([
      eventRepo.findEventsByUserIdentifiersPaginated([userObjectId], page, limit, opts),
      eventRepo.countEventsByUserIdentifiers([userObjectId], baseOpts),
      eventRepo.countEventsByUserIdentifiers([userObjectId], { ...baseOpts, statuses: ["in_progress"] as EventStatus[] }),
      eventRepo.countEventsByUserIdentifiers([userObjectId], { ...baseOpts, statuses: ["upcoming"] as EventStatus[] }),
      eventRepo.countEventsByUserIdentifiers([userObjectId], { ...baseOpts, statuses: ["completed"] as EventStatus[] }),
      eventRepo.countEventsByUserIdentifiers([userObjectId], { ...baseOpts, statuses: ["draft"] as EventStatus[] }),
    ]);

  const events = result.events.map((doc) =>
    mapToMyEventItem(doc, userObjectId, userRole),
  );

  const counts = {
    all: countAll,
    in_progress: countInProgress,
    upcoming: countUpcoming,
    completed: countCompleted,
    draft: countDraft,
  };

  return { ...result, events, counts };
};

/** Lista paginada de eventos que o usuário NÃO participa */
export const getNotInvolvedEventsPaginated = async (
  userIdOrUsername: string | { uid?: string; _id?: any },
  page = 1,
  limit = 10,
  opts?: EventQueryOpts,
) => {
  const identifiers: Array<Types.ObjectId> = [];

  if (typeof userIdOrUsername === "string") {
    const r = await resolveUserToObjectId(userIdOrUsername);
    if (r) identifiers.push(r);
  } else if (userIdOrUsername && typeof userIdOrUsername === "object") {
    if (
      userIdOrUsername._id &&
      Types.ObjectId.isValid(String(userIdOrUsername._id))
    ) {
      identifiers.push(new Types.ObjectId(String(userIdOrUsername._id)));
    } else if (userIdOrUsername._id) {
      const maybe = await resolveUserToObjectId(String(userIdOrUsername._id));
      if (maybe) identifiers.push(maybe);
    }
    if (userIdOrUsername.uid) {
      const r = await resolveUserToObjectId(String(userIdOrUsername.uid));
      if (r) identifiers.push(r);
    }
  }

  if (identifiers.length === 0) {
    return eventRepo.findAllEventsPaginated(page, limit, {
      ...(opts ?? {}),
      onlyPublished: true,
    });
  }

  return eventRepo.findEventsNotInvolvingUserPaginated(
    identifiers,
    page,
    limit,
    { ...(opts ?? {}), onlyPublished: true },
  );
};

/** Lista paginada de eventos pendentes (upcoming) */
export const getPendingEventsPaginated = async (
  page = 1,
  limit = 10,
  opts?: EventQueryOpts,
) => {
  return eventRepo.findPendingEventsPaginated(page, limit, opts);
};

/** Lista paginada de todos os eventos */
export const getAllEventsPaginated = async (
  page = 1,
  limit = 10,
  opts?: EventQueryOpts,
) => {
  return eventRepo.findAllEventsPaginated(page, limit, opts);
};

/**
 * Recupera evento por id.
 * Se o evento for privado ou unlisted, verifica se requesterId é membro.
 */
export const getEventById = async (id: string, requesterId?: string) => {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestError("ID inválido");
  const event = await eventRepo.findEventById(id);
  if (!event) throw new NotFoundError("Evento não encontrado.");

  const visibility = (event as any).settings?.visibility as string | undefined;
  if (visibility === "private" || visibility === "unlisted") {
    if (!requesterId)
      throw new ForbiddenError("Acesso restrito a membros do evento.");
    const user = await userRepo.findUserByUid(requesterId);
    if (!user) throw new ForbiddenError("Acesso restrito a membros do evento.");
    const memberIds: string[] = ((event as any).memberIds ?? []).map(
      (id: any) => String(id),
    );
    if (!memberIds.includes(String(user._id))) {
      throw new ForbiddenError("Acesso restrito a membros do evento.");
    }
  }

  return event;
};

/** Recupera evento por slug (lança se não encontrado) */
export const getEventBySlug = async (slug: string) => {
  if (!slug || typeof slug !== "string")
    throw new BadRequestError("Slug inválido.");
  const event = await eventRepo.findEventBySlug(slug);
  if (!event) throw new NotFoundError("Evento não encontrado.");
  return event;
};

/** Modifica evento — aqui aplicamos mínima validação */
export const modifyEvent = async (
  id: string,
  updates: Partial<AcademicEvent>,
) => {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestError("ID inválido");
  const updated = await eventRepo.updateEvent(id, updates as any);
  if (!updated)
    throw new NotFoundError("Evento não encontrado para atualizar.");
  return updated;
};

/** Remove evento (hard delete). Mantido para compatibilidade interna. */
export const removeEvent = async (id: string) => {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestError("ID inválido");
  const deleted = await eventRepo.deleteEvent(id);
  if (!deleted) throw new NotFoundError("Evento não encontrado para deletar.");
  return deleted;
};

/**
 * Soft delete do evento via lifecycle plugin.
 * A permissao ja foi verificada pelo middleware requireOrganizer.
 */
export const deleteEvent = async (eventId: string, userId: string) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const user = await userRepo.findUserByUid(userId);
  const deleted = await eventRepo.softDeleteEvent(
    eventId,
    user?._id as Types.ObjectId | undefined,
  );
  if (!deleted) throw new NotFoundError("Evento não encontrado para remover.");

  const imageId = (deleted as any)?.image?.imageId;
  if (imageId) {
    try {
      await processImageService.deleteImage(imageId);
    } catch (err) {
      console.warn(
        "(deleteEvent) Falha ao deletar imagem do evento no Cloudinary:",
        err,
      );
    }
  }

  return deleted;
};

/** Eventos recentes nos quais o usuário autenticado participa (máximo 20). */
export const getUserRecentEvents = async (uid: string, limit = 20) => {
  const clampedLimit = Math.min(Math.max(1, limit), 20);
  const user = await userRepo.findUserByUid(uid);
  if (!user) return [];
  return eventRepo.findRecentEventsByUserIdentifiers([user._id], clampedLimit);
};

/**
 * Lista os membros do evento já populados pelo loadEvent.
 * Retorna o array members injetado pelo middleware.
 */
export const listMembers = (event: AcademicEvent) => {
  return event.members ?? [];
};

/**
 * Remove membro do evento. Não pode remover o último organizer.
 * O caller deve ser organizer (verificado pelo middleware requireOrganizer).
 */
export const removeMember = async (
  event: AcademicEvent,
  targetUserId: string,
) => {
  const target = await userRepo.findUserByUid(targetUserId);
  if (!target) throw new NotFoundError("Usuário não encontrado.");

  const targetObjectId = target._id as Types.ObjectId;

  const isOrganizer = event.organizers?.some((o) => o.uid === targetUserId);
  if (isOrganizer) {
    const remainingOrganizers = event.organizers?.length ?? 0;
    if (remainingOrganizers <= 1) {
      throw new BadRequestError(
        "Não é possível remover o único organizador do evento.",
      );
    }
  }

  const updated = await eventRepo.removeMemberFromEvent(
    event.id,
    targetObjectId,
  );
  if (!updated) throw new NotFoundError("Evento não encontrado.");

  return formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;
};

/**
 * Promove membro existente a organizer.
 * O caller deve ser organizer (verificado pelo middleware requireOrganizer).
 */
export const setOrganizer = async (
  event: AcademicEvent,
  targetUserId: string,
) => {
  const target = await userRepo.findUserByUid(targetUserId);
  if (!target) throw new NotFoundError("Usuário não encontrado.");

  const targetObjectId = target._id as Types.ObjectId;

  const isMember = event.memberIds?.includes(String(targetObjectId));
  if (!isMember)
    throw new BadRequestError(
      "O usuário precisa ser membro do evento antes de ser promovido a organizador.",
    );

  const alreadyOrganizer = event.organizers?.some(
    (o) => o.uid === targetUserId,
  );
  if (alreadyOrganizer)
    throw new ConflictError("O usuário já é organizador do evento.");

  const updated = await eventRepo.addOrganizerToEvent(event.id, targetObjectId);
  if (!updated) throw new NotFoundError("Evento não encontrado.");

  return formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;
};

/**
 * Remove role de organizer sem remover do evento.
 * O caller deve ser organizer. Não pode remover o único organizer.
 */
export const removeOrganizer = async (
  event: AcademicEvent,
  targetUserId: string,
) => {
  const target = await userRepo.findUserByUid(targetUserId);
  if (!target) throw new NotFoundError("Usuário não encontrado.");

  const targetObjectId = target._id as Types.ObjectId;

  const isOrganizer = event.organizers?.some((o) => o.uid === targetUserId);
  if (!isOrganizer)
    throw new BadRequestError("O usuário não é organizador deste evento.");

  const remainingOrganizers = event.organizers?.length ?? 0;
  if (remainingOrganizers <= 1) {
    throw new BadRequestError(
      "Não é possível remover o único organizador do evento.",
    );
  }

  const updated = await eventRepo.removeOrganizerFromEvent(
    event.id,
    targetObjectId,
  );
  if (!updated) throw new NotFoundError("Evento não encontrado.");

  return formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;
};

/**
 * O próprio usuário sai do evento.
 * Organizador não pode sair se for o único organizer.
 */
export const leaveEvent = async (event: AcademicEvent, userId: string) => {
  const user = await userRepo.findUserByUid(userId);
  if (!user) throw new NotFoundError("Usuário não encontrado.");

  const userObjectId = user._id as Types.ObjectId;

  const isOrganizer = event.organizers?.some((o) => o.uid === userId);
  if (isOrganizer) {
    const remainingOrganizers = event.organizers?.length ?? 0;
    if (remainingOrganizers <= 1) {
      throw new BadRequestError(
        "Você é o único organizador. Transfira a organização antes de sair.",
      );
    }
  }

  const updated = await eventRepo.removeMemberFromEvent(event.id, userObjectId);
  if (!updated) throw new NotFoundError("Evento não encontrado.");

  // Notifica os organizers que um membro saiu
  const organizers = event.organizers ?? [];
  for (const org of organizers) {
    if (org.uid === userId) continue;
    await NotificationService.dispatchNotification({
      userId: org.id,
      title: "Membro saiu do evento",
      message: `${user.name} saiu de "${event.name}".`,
      type: "event",
      content: {
        eventId: event.id,
        eventName: event.name,
        actor: {
          id: String(userObjectId),
          name: user.name,
          avatarUrl: (user as any).avatar ?? undefined,
        },
      },
    });
  }

  return { left: true };
};

/**
 * Inverte o estado isFeatured do evento.
 * Apenas admins devem chamar este método (verificado no controller/middleware).
 */
export const toggleEventFeatured = async (eventId: string) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const event = await eventRepo.findEventById(eventId);
  if (!event) throw new NotFoundError("Evento não encontrado.");

  const currentFeatured = (event as any).isFeatured ?? false;
  const updated = await eventRepo.setEventFeatured(eventId, !currentFeatured);
  if (!updated)
    throw new NotFoundError("Evento não encontrado para atualizar.");

  return {
    id: String(updated._id),
    isFeatured: (updated as any).isFeatured as boolean,
  };
};

/**
 * Lista paginada de eventos em destaque com contexto do usuário autenticado.
 */
export const getFeaturedEventsPaginated = async (
  userId: string,
  page = 1,
  limit = 10,
) => {
  const user = await userRepo.findUserByUid(userId);
  const userObjectId = user?._id as Types.ObjectId | undefined;

  const result = await eventRepo.findFeaturedEventsPaginated(page, limit);
  const items = result.events.map((doc) =>
    mapToFeaturedEventItem(doc, userObjectId),
  );

  return { ...result, events: items };
};

/**
 * Busca visão completa de um evento público por slug para a página de visualização.
 * Retorna dados do evento + recursos compactos (projetos, disciplinas) em uma única chamada.
 * Forms, evaluations e reports retornam vazios até seus repositórios serem implementados.
 */
export const getEventView = async (
  slug: string,
  userId: string,
): Promise<EventViewResponse> => {
  // Resolve usuário primeiro para incluir eventos privados onde é membro
  const user = await userRepo.findUserByUid(userId);
  const userObjectId = user?._id as Types.ObjectId | undefined;

  const event = await eventRepo.findAvailableEventBySlug(slug, userObjectId);
  if (!event) throw new NotFoundError("Evento não encontrado.");

  const eventId = String((event as any)._id);
  const memberIds: unknown[] = (event as any).memberIds ?? [];
  const organizerIds: unknown[] = (event as any).organizerIds ?? [];

  const isUserMember = userObjectId
    ? memberIds.some((id) => String(id) === String(userObjectId))
    : false;
  const isUserOrganizer = userObjectId
    ? organizerIds.some((id) => String(id) === String(userObjectId))
    : false;

  const reg = (event as any).settings?.registration;
  const isOpenForRegistration = reg?.enabled === true;
  const allowsDirectJoin =
    isOpenForRegistration && reg?.requireApproval !== true;
  const maxParticipants = reg?.maxParticipants ?? null;
  const memberCount = memberIds.length;
  const availableVacancies =
    maxParticipants != null ? Math.max(0, maxParticipants - memberCount) : null;

  const [projectsResult, disciplinesRaw, disciplinesTotal] = await Promise.all([
    projectRepo.findProjectsPaged({ eventId, limit: 10 }),
    disciplineRepo.findDisciplines({ eventId, limit: 10 }),
    disciplineRepo.countDisciplines({ eventId }),
  ]);

  const projects = projectsResult.items.map((p: any) => ({
    id: String(p._id),
    name: p.name,
    avatarUrl: p.avatarUrl ?? null,
    status: p.status ?? undefined,
  }));

  const disciplines = (disciplinesRaw as any[]).map((d: any) => ({
    id: String(d._id),
    name: d.name,
    avatarUrl: d.avatarUrl ?? null,
    description: d.description ?? null,
  }));

  return {
    id: eventId,
    name: (event as any).name,
    slug: (event as any).slug,
    shortDescription: (event as any).shortDescription ?? null,
    description: (event as any).description ?? null,
    status: (event as any).status ?? undefined,
    imageUrl: (event as any).image?.url ?? null,
    period: (event as any).period ?? null,
    location: (event as any).location ?? null,
    isPublished: (event as any).isPublished ?? false,
    publishedAt: (event as any).publishedAt
      ? new Date((event as any).publishedAt).toISOString()
      : null,
    setupPercent: (event as any).setup?.percent ?? undefined,
    memberCount,
    projectCount: ((event as any).projectIds ?? []).length,
    isUserMember,
    isUserOrganizer,
    isOpenForRegistration,
    allowsDirectJoin,
    availableVacancies,
    createdAt: new Date((event as any).createdAt).toISOString(),
    resources: {
      projects: { items: projects, total: projectsResult.total },
      disciplines: { items: disciplines, total: disciplinesTotal },
      forms: { items: [], total: 0 },
      evaluations: { items: [], total: 0 },
      reports: { items: [], total: 0 },
    },
  };
};

/**
 * Highlights globais de eventos disponíveis para o header da página.
 * Independente dos filtros de listagem — reflete o estado atual do sistema.
 */
export const getAvailableEventsHighlights = async (userId: string) => {
  const user = await userRepo.findUserByUid(userId);
  const userObjectId = user?._id as Types.ObjectId | undefined;
  return eventRepo.findAvailableEventsHighlights(userObjectId);
};

/**
 * Eventos do usuário com startDate dentro de um range (sem paginação).
 * dateFrom/dateTo esperados como "YYYY-MM-DD".
 */
export const getUserEventsCalendar = async (
  uid: string,
  dateFrom: string,
  dateTo: string,
  isPublished?: boolean,
) => {
  const user = await userRepo.findUserByUid(uid);
  if (!user) return [];

  const userObjectId = user._id as Types.ObjectId;

  const docs = await eventRepo.findUserEventsByDateRange(
    [userObjectId],
    dateFrom,
    dateTo,
    isPublished,
  );

  return docs.map((doc) => mapToCalendarEventItem(doc, userObjectId));
};

/**
 * Eventos do usuário sem startDate definido.
 * Retorna data + meta com total e draftCount.
 */
export const getUserEventsAwaitingDate = async (uid: string) => {
  const user = await userRepo.findUserByUid(uid);
  if (!user) return { data: [], meta: { total: 0, draftCount: 0 } };

  const userObjectId = user._id as Types.ObjectId;
  const userRole = (user as any).role as string | undefined;

  const { events, draftCount } = await eventRepo.findUserEventsAwaitingDate([userObjectId]);

  const data = events.map((doc) => mapToMyEventItem(doc, userObjectId, userRole));
  return { data, meta: { total: events.length, draftCount } };
};

/**
 * Lista paginada de todos os eventos públicos do app com contexto do usuário autenticado.
 * Suporta busca por nome, filtros de status/isPublished e ordenação.
 * Retorna counts por categoria (all/published/draft) aplicando os filtros ativos sem isPublished.
 */
export const getAvailableEventsPaginated = async (
  userId: string,
  page = 1,
  limit = 20,
  opts?: AvailableEventsQueryOpts,
) => {
  const user = await userRepo.findUserByUid(userId);
  const userObjectId = user?._id as Types.ObjectId | undefined;
  const userRole = user ? (user as any).role : undefined;

  // baseOpts: mesmos filtros ativos mas sem isPublished — base para calcular counts por categoria
  const { isPublished: _omit, ...baseOpts } = opts ?? {};

  const [result, countAll, countPublished, countDraft] = await Promise.all([
    eventRepo.findAvailableEventsPaginated(page, limit, opts, userObjectId),
    eventRepo.countAvailableEvents(baseOpts, userObjectId),
    eventRepo.countAvailableEvents({ ...baseOpts, isPublished: true }, userObjectId),
    eventRepo.countAvailableEvents({ ...baseOpts, isPublished: false }, userObjectId),
  ]);

  const items = result.events.map((doc) =>
    mapToAppEventItem(doc, userObjectId, userRole),
  );

  return {
    ...result,
    events: items,
    counts: { all: countAll, published: countPublished, draft: countDraft },
  };
};
