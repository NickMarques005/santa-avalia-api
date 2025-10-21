import * as eventRepo from "../repositories/event.repository";
import * as userRepo from "../../users/repositories/user.repository";
import { Types } from "mongoose";
import { BadRequestError, ConflictError, NotFoundError } from "@utils/errors";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { toObjectIdArray } from "@utils/helpers/convert/convertEntityIds.helpers";
import { AcademicEventDocument } from "@app-types/models/event.model.types";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import generateEventSlug from "@utils/helpers/generate/generateResourceSlug.helper";
import { resolveUserToObjectId } from "@domains/users/helpers/resolveUserIdentifiers.helper";
import { buildUserIdentifiersFromUserDoc } from "@domains/users/helpers/buildUserIdentifiersFromUserDoc";
import { EventQueryOpts } from "../types/event.query.types";

/**
 * Cria um novo evento (validações mínimas + normalizações)
 */
export const createNewEvent = async (
  payload: Partial<AcademicEvent> & { organizerId: string }
) => {
  if (!payload) throw new BadRequestError("Payload inválido.");

  const organizerToCreateEvent = await userRepo.findUserByUid(
    payload.organizerId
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
      "É preciso conter pelo menos 1 organizador para criar um novo evento."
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
      `Identificador de usuário não encontrado/resolvido: ${str}`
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
      `Identificador de membro não encontrado/resolvido: ${s}`
    );
  }

  const finalMemberObjectIds = Array.from(memberObjectIdSet).map(
    (x) => new Types.ObjectId(x)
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
        ", "
      )}`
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
          "Já existe um evento com este identificador (slug). Tente outro nome."
        );
      }
      if (dupKeys.includes("nameNormalized")) {
        throw new ConflictError(
          "Já existe um evento com este nome. Por favor, escolha outro nome."
        );
      }

      // fallback para qualquer outra chave
      const dupField = dupKeys.length > 0 ? dupKeys[0] : "valor duplicado";
      throw new ConflictError(
        `Conflito: já existe um recurso com ${dupField}.`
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
  opts?: EventQueryOpts
) => {
  if (!username || username.trim().length === 0) {
    return { events: [], total: 0, page, limit, totalPages: 0 };
  }
  const user = await userRepo.findUserByUsername(username);
  if (!user) return { events: [], total: 0, page, limit, totalPages: 0 };
  const identifiers = buildUserIdentifiersFromUserDoc(user);
  if (identifiers.length === 0)
    return { events: [], total: 0, page, limit, totalPages: 0 };

  return eventRepo.findEventsByUserIdentifiersPaginated(
    identifiers,
    page,
    limit,
    opts
  );
};

/** Lista paginada (por id/uid - backward compat) */
export const getUserEventsPaginated = async (
  userIdentifier: string,
  page = 1,
  limit = 10,
  opts?: EventQueryOpts
) => {
  if (!userIdentifier || String(userIdentifier).trim().length === 0) {
    return { events: [], total: 0, page, limit, totalPages: 0 };
  }
  const resolved = await resolveUserToObjectId(userIdentifier);
  if (!resolved) return { events: [], total: 0, page, limit, totalPages: 0 };
  return eventRepo.findEventsByUserIdentifiersPaginated(
    [resolved],
    page,
    limit,
    opts
  );
};

/** Lista paginada de eventos que o usuário NÃO participa */
export const getNotInvolvedEventsPaginated = async (
  userIdOrUsername: string | { uid?: string; _id?: any },
  page = 1,
  limit = 10,
  opts?: EventQueryOpts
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
    { ...(opts ?? {}), onlyPublished: true }
  );
};

/** Lista paginada de eventos pendentes (upcoming) */
export const getPendingEventsPaginated = async (
  page = 1,
  limit = 10,
  opts?: EventQueryOpts
) => {
  return eventRepo.findPendingEventsPaginated(page, limit, opts);
};

/** Lista paginada de todos os eventos */
export const getAllEventsPaginated = async (
  page = 1,
  limit = 10,
  opts?: EventQueryOpts
) => {
  return eventRepo.findAllEventsPaginated(page, limit, opts);
};

/** Recupera evento por id (lança se não encontrado) -- mantive sua versão */
export const getEventById = async (id: string) => {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestError("ID inválido");
  const event = await eventRepo.findEventById(id);
  if (!event) throw new NotFoundError("Evento não encontrado.");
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
  updates: Partial<AcademicEvent>
) => {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestError("ID inválido");
  const updated = await eventRepo.updateEvent(id, updates as any);
  if (!updated)
    throw new NotFoundError("Evento não encontrado para atualizar.");
  return updated;
};

/** Remove evento (hard delete). */
export const removeEvent = async (id: string) => {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestError("ID inválido");
  const deleted = await eventRepo.deleteEvent(id);
  if (!deleted) throw new NotFoundError("Evento não encontrado para deletar.");
  return deleted;
};
