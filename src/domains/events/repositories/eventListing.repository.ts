import { Types } from "mongoose";
import { AcademicEventModel } from "../models/event.model";
import { normalizeObjectIds } from "@utils/helpers/convert/normalizeObjectIds.helper";
import { applyQueryOptsToFilter } from "../helpers/applyQuery";
import { EventQueryOpts, MyEventsQueryOpts } from "../types/event.query.types";
import { mapEventSortToDatabase } from "../helpers/mapSortToDatabase";
import {
  findEventsSortedByEventDate,
  resolvePeriodToDateObjects,
} from "./eventCore.repository";

function buildUserEventsQuery(
  cleanIdentifiers: Types.ObjectId[],
  opts?: MyEventsQueryOpts
): Record<string, any> {
  const query: any = { memberIds: { $in: cleanIdentifiers }, isDeleted: { $ne: true } };
  applyQueryOptsToFilter(query, opts);

  if (opts?.search?.trim()) {
    query.name = { $regex: opts.search.trim(), $options: "i" };
  }

  if (opts?.updatedPeriod) {
    const range = resolvePeriodToDateObjects(opts.updatedPeriod);
    if (range) query.updatedAt = { $gte: range.gte, $lte: range.lte };
  }

  if (opts?.isPublished !== undefined) {
    query.isPublished = opts.isPublished === false ? { $ne: true } : true;
  }

  return query;
}

/**
 * Paginação para eventos que contenham qualquer dos identificadores passados.
 * Aceita MyEventsQueryOpts para filtros de busca, período de atualização e isPublished.
 */
export const findEventsByUserIdentifiersPaginated = async (
  userIdentifiers: Array<string | Types.ObjectId>,
  page = 1,
  limit = 10,
  opts?: MyEventsQueryOpts
) => {
  const { objectIds: cleanIdentifiers } = normalizeObjectIds(userIdentifiers);

  if (cleanIdentifiers.length === 0) {
    return { events: [], total: 0, page, limit, totalPages: 0 };
  }

  const skip = (page - 1) * limit;
  const query = buildUserEventsQuery(cleanIdentifiers, opts);

  const [events, total] = await Promise.all([
    opts?.sort === "eventDate"
      ? findEventsSortedByEventDate(query, skip, limit)
      : AcademicEventModel.find(query)
          .sort(mapEventSortToDatabase(opts?.sort) ?? { "period.startDate": 1, _id: 1 })
          .skip(skip)
          .limit(limit)
          .lean()
          .exec(),
    AcademicEventModel.countDocuments(query).exec(),
  ]);

  return { events, total, page, limit, totalPages: Math.ceil(total / limit) };
};

/**
 * Contagem de eventos por identificadores de usuário. Reutiliza buildUserEventsQuery
 * para garantir consistência com findEventsByUserIdentifiersPaginated.
 */
export const countEventsByUserIdentifiers = async (
  userIdentifiers: Array<string | Types.ObjectId>,
  opts?: MyEventsQueryOpts
): Promise<number> => {
  const { objectIds: cleanIdentifiers } = normalizeObjectIds(userIdentifiers);
  if (cleanIdentifiers.length === 0) return 0;
  const query = buildUserEventsQuery(cleanIdentifiers, opts);
  return AcademicEventModel.countDocuments(query).exec();
};

/** Eventos pendentes/upcoming (paginado).
 *  Se opts.status estiver presente, será respeitado; senão usamos 'upcoming' por padrão.
 */
export const findPendingEventsPaginated = async (page = 1, limit = 10, opts?: EventQueryOpts) => {
  const skip = (page - 1) * limit;
  const effectiveOpts = { ...(opts ?? {}), status: opts?.status ?? "upcoming" };
  const query: any = {};
  applyQueryOptsToFilter(query, effectiveOpts);

  const sortObj = mapEventSortToDatabase(effectiveOpts.sort) ?? { "period.startDate": 1 };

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

  const [events, total] = await Promise.all([
    AcademicEventModel.find(query).sort(sortObj).skip(skip).limit(limit).lean().exec(),
    AcademicEventModel.countDocuments(query).exec(),
  ]);

  return { events, total, page, limit, totalPages: Math.ceil(total / limit) };
};

/**
 * Eventos recentes nos quais o usuário participa (sem paginação, apenas limit).
 * Ordenados por updatedAt desc para refletir atividade mais recente.
 */
export const findRecentEventsByUserIdentifiers = async (
  userIdentifiers: Array<string | Types.ObjectId>,
  limit = 20,
) => {
  const { objectIds: cleanIdentifiers } = normalizeObjectIds(userIdentifiers);
  if (cleanIdentifiers.length === 0) return [];

  return AcademicEventModel.find({
    memberIds: { $in: cleanIdentifiers },
    isDeleted: { $ne: true },
  })
    .sort({ updatedAt: -1 })
    .limit(limit)
    .lean()
    .exec();
};
