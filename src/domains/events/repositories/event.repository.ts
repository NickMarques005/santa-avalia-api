// src/domains/events/repositories/event.repository.ts
import { Types } from "mongoose";
import { AcademicEventModel } from "../models/event.model";
import { AcademicEventDocument } from "@app-types/models/event.model.types";
import { normalizeObjectIds } from "@utils/helpers/convert/normalizeObjectIds.helper";
import { applyQueryOptsToFilter } from "../helpers/applyQuery";
import { EventQueryOpts } from "../types/event.query.types";
import { mapEventSortToDatabase } from "../helpers/mapSortToDatabase";

/**
 * Repository para CRUD / buscas paginadas de eventos.
 * Agora todas as funções paginadas aceitam `opts?: EventQueryOpts`
 * onde podem vir: statuses, sort, onlyPublished, etc.
 */

/** Cria evento */
export const createEvent = async (data: Partial<AcademicEventDocument>) => {
  return AcademicEventModel.create(data);
};

/** Busca evento por id (retorna documento mongoose) */
export const findEventById = async (id: string | Types.ObjectId) => {
  return AcademicEventModel.findById(id).exec();
};

/** Busca evento por slug (retorna documento mongoose) */
export const findEventBySlug = async (slug: string) => {
  return AcademicEventModel.findOne({ slug }).exec();
};

/** Busca eventos onde um usuário é membro (não paginado) */
export const findEventsByUserId = async (userId: string | Types.ObjectId) => {
  const query: any = { memberIds: userId };
  applyQueryOptsToFilter(query);
  return AcademicEventModel.find(query).sort({ "period.startDate": 1 }).lean().exec();
};

/**
 * Paginação básica para eventos de um usuário (aceita um único identificador)
 */
export const findEventsByUserIdPaginated = async (
  userId: string | Types.ObjectId,
  page = 1,
  limit = 10,
  opts?: EventQueryOpts
) => {
  const skip = (page - 1) * limit;
  const query: any = { memberIds: userId };
  applyQueryOptsToFilter(query, opts);

  const sortObj = mapEventSortToDatabase(opts?.sort) ?? { "period.startDate": 1 };

  console.log("[eventRepo] findEventsByUserIdPaginated - query, opts, sortObj:", {
    query,
    opts,
    sortObj,
    skip,
    limit,
  });

  const [events, total] = await Promise.all([
    AcademicEventModel.find(query).sort(sortObj).skip(skip).limit(limit).lean().exec(),
    AcademicEventModel.countDocuments(query).exec(),
  ]);

  return { events, total, page, limit, totalPages: Math.ceil(total / limit) };
};

/**
 * Paginação para eventos que contenham qualquer dos identificadores passados
 */
export const findEventsByUserIdentifiersPaginated = async (
  userIdentifiers: Array<string | Types.ObjectId>,
  page = 1,
  limit = 10,
  opts?: EventQueryOpts
) => {
  // normaliza e filtra apenas ObjectIds válidos
  const { objectIds: cleanIdentifiers } = normalizeObjectIds(userIdentifiers);

  if (cleanIdentifiers.length === 0) {
    return { events: [], total: 0, page, limit, totalPages: 0 };
  }

  const skip = (page - 1) * limit;
  const query: any = { memberIds: { $in: cleanIdentifiers } };
  applyQueryOptsToFilter(query, opts);

  const sortObj = mapEventSortToDatabase(opts?.sort) ?? { "period.startDate": 1 };

  console.log("[eventRepo] findEventsByUserIdentifiersPaginated - query, opts, sortObj:", {
    query,
    opts,
    sortObj,
    identifiersCount: cleanIdentifiers.length,
    skip,
    limit,
  });

  const [events, total] = await Promise.all([
    AcademicEventModel.find(query).sort(sortObj).skip(skip).limit(limit).lean().exec(),
    AcademicEventModel.countDocuments(query).exec(),
  ]);

  return { events, total, page, limit, totalPages: Math.ceil(total / limit) };
};

/** Eventos pendentes/upcoming (paginado).
 *  Se opts.statuses estiver presente, será respeitado; senão usamos 'upcoming' por padrão.
 */
export const findPendingEventsPaginated = async (page = 1, limit = 10, opts?: EventQueryOpts) => {
  const skip = (page - 1) * limit;
  const effectiveOpts = { ...(opts ?? {}), statuses: opts?.statuses ?? ["upcoming"] };
  const query: any = {};
  applyQueryOptsToFilter(query, effectiveOpts);

  const sortObj = mapEventSortToDatabase(effectiveOpts.sort) ?? { "period.startDate": 1 };

  console.log("[eventRepo] findPendingEventsPaginated - query, opts, sortObj:", {
    query,
    effectiveOpts,
    sortObj,
    skip,
    limit,
  });


  const [events, total] = await Promise.all([
    AcademicEventModel.find(query).sort(sortObj).skip(skip).limit(limit).lean().exec(),
    AcademicEventModel.countDocuments(query).exec(),
  ]);

  return { events, total, page, limit, totalPages: Math.ceil(total / limit) };
};

/**
 * Eventos onde o usuário NÃO está envolvido (paginação).
 */
export const findEventsNotInvolvingUserPaginated = async (
  userIdentifiers: Array<string | Types.ObjectId>,
  page = 1,
  limit = 10,
  opts?: EventQueryOpts
) => {
  const skip = (page - 1) * limit;
  const baseQuery: any = { memberIds: { $nin: userIdentifiers } };
  applyQueryOptsToFilter(baseQuery, opts);

  const sortObj = mapEventSortToDatabase(opts?.sort) ?? { "period.startDate": 1 };

  console.log("[eventRepo] findEventsNotInvolvingUserPaginated - query, opts, sortObj:", {
    baseQuery,
    opts,
    sortObj,
    skip,
    limit,
  });

  const [events, total] = await Promise.all([
    AcademicEventModel.find(baseQuery).sort(sortObj).skip(skip).limit(limit).lean().exec(),
    AcademicEventModel.countDocuments(baseQuery).exec(),
  ]);

  return { events, total, page, limit, totalPages: Math.ceil(total / limit) };
};

/** Lista paginada de todos os eventos (com opts). */
export const findAllEventsPaginated = async (page = 1, limit = 10, opts?: EventQueryOpts) => {
  const skip = (page - 1) * limit;
  const query: any = {};
  applyQueryOptsToFilter(query, opts);

  const sortObj = mapEventSortToDatabase(opts?.sort) ?? { createdAt: -1 };

  console.log("[eventRepo] findAllEventsPaginated - query, opts, sortObj:", { query, opts, sortObj, skip, limit });

  const [events, total] = await Promise.all([
    AcademicEventModel.find(query).sort(sortObj).skip(skip).limit(limit).lean().exec(),
    AcademicEventModel.countDocuments(query).exec(),
  ]);

  return { events, total, page, limit, totalPages: Math.ceil(total / limit) };
};

/** Atualiza evento e retorna novo documento */
export const updateEvent = async (eventId: string | Types.ObjectId, updates: Partial<AcademicEventDocument>) => {
  return AcademicEventModel.findByIdAndUpdate(eventId, updates, { new: true }).exec();
};

/** Deleta evento (hard delete). */
export const deleteEvent = async (eventId: string | Types.ObjectId) => {
  return AcademicEventModel.findByIdAndDelete(eventId).exec();
};