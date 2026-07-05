// src/domains/events/repositories/event.repository.ts
import { SortOrder, Types } from "mongoose";
import { AcademicEventModel } from "../models/event.model";
import { AcademicEventDocument } from "@app-types/models/event.model.types";
import { normalizeObjectIds } from "@utils/helpers/convert/normalizeObjectIds.helper";
import { applyQueryOptsToFilter } from "../helpers/applyQuery";
import { AvailableEventsQueryOpts, EventQueryOpts, MyEventsQueryOpts } from "../types/event.query.types";
import { mapEventSortToDatabase } from "../helpers/mapSortToDatabase";

function toDateStr(d: Date): string {
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const da = String(d.getDate()).padStart(2, "0");
  return `${y}-${mo}-${da}`;
}

function resolvePeriodToDateRange(period: string): { gte: string; lte: string } | null {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();

  switch (period) {
    case "thisWeek": {
      const day = now.getDay();
      const monday = new Date(y, m, d - (day === 0 ? 6 : day - 1));
      const sunday = new Date(y, m, monday.getDate() + 6);
      return { gte: toDateStr(monday), lte: toDateStr(sunday) };
    }
    case "thisMonth":
      return {
        gte: toDateStr(new Date(y, m, 1)),
        lte: toDateStr(new Date(y, m + 1, 0)),
      };
    case "next30Days": {
      const end = new Date(y, m, d + 30);
      return { gte: toDateStr(now), lte: toDateStr(end) };
    }
    case "next3Months": {
      const end = new Date(y, m + 3, d);
      return { gte: toDateStr(now), lte: toDateStr(end) };
    }
    case "lastMonth":
      return {
        gte: toDateStr(new Date(y, m - 1, 1)),
        lte: toDateStr(new Date(y, m, 0)),
      };
    case "last3Months": {
      const start = new Date(y, m - 3, d);
      return { gte: toDateStr(start), lte: toDateStr(now) };
    }
    case "thisYear":
      return {
        gte: toDateStr(new Date(y, 0, 1)),
        lte: toDateStr(new Date(y, 11, 31)),
      };
    default:
      return null;
  }
}

// Converte o range de strings "YYYY-MM-DD" para objetos Date (horário local) para filtrar campos Date do Mongoose
function resolvePeriodToDateObjects(period: string): { gte: Date; lte: Date } | null {
  const range = resolvePeriodToDateRange(period);
  if (!range) return null;
  const gte = new Date(`${range.gte}T00:00:00`);
  const lte = new Date(`${range.lte}T23:59:59.999`);
  return { gte, lte };
}

function mapAvailableEventSort(sort?: string): Record<string, SortOrder> {
  switch (sort) {
    case "dateAsc":  return { "period.startDate": 1 };
    case "nameAsc":  return { name: 1 };
    case "nameDesc": return { name: -1 };
    default:         return { "period.startDate": -1 }; // dateDesc padrão
  }
}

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

function buildUserEventsQuery(
  cleanIdentifiers: Types.ObjectId[],
  opts?: MyEventsQueryOpts
): Record<string, any> {
  const query: any = { memberIds: { $in: cleanIdentifiers } };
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
  const sortObj = mapEventSortToDatabase(opts?.sort) ?? { "period.startDate": 1 };

  const [events, total] = await Promise.all([
    AcademicEventModel.find(query).sort(sortObj).skip(skip).limit(limit).lean().exec(),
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

  return AcademicEventModel.find({ memberIds: { $in: cleanIdentifiers } })
    .sort({ updatedAt: -1 })
    .limit(limit)
    .lean()
    .exec();
};

/** Atualiza evento e retorna novo documento */
export const updateEvent = async (eventId: string | Types.ObjectId, updates: Partial<AcademicEventDocument>) => {
  return AcademicEventModel.findByIdAndUpdate(eventId, updates, { new: true }).exec();
};

/** Deleta evento (hard delete). */
export const deleteEvent = async (eventId: string | Types.ObjectId) => {
  return AcademicEventModel.findByIdAndDelete(eventId).exec();
};

/** Adiciona usuarios ao memberIds (evita duplicatas com $addToSet). */
export const addMembersToEvent = async (
  eventId: string | Types.ObjectId,
  userIds: Types.ObjectId[]
) => {
  return AcademicEventModel.findByIdAndUpdate(
    eventId,
    { $addToSet: { memberIds: { $each: userIds } } },
    { new: true }
  ).exec();
};

/** Remove usuario de memberIds e organizerIds do evento. */
export const removeMemberFromEvent = async (
  eventId: string | Types.ObjectId,
  userId: Types.ObjectId
) => {
  return AcademicEventModel.findByIdAndUpdate(
    eventId,
    { $pull: { memberIds: userId, organizerIds: userId } },
    { new: true }
  ).exec();
};

/** Promove usuario a organizer (deve ja ser membro). */
export const addOrganizerToEvent = async (
  eventId: string | Types.ObjectId,
  userId: Types.ObjectId
) => {
  return AcademicEventModel.findByIdAndUpdate(
    eventId,
    { $addToSet: { organizerIds: userId } },
    { new: true }
  ).exec();
};

/** Remove usuario de organizerIds (mantem em memberIds). */
export const removeOrganizerFromEvent = async (
  eventId: string | Types.ObjectId,
  userId: Types.ObjectId
) => {
  return AcademicEventModel.findByIdAndUpdate(
    eventId,
    { $pull: { organizerIds: userId } },
    { new: true }
  ).exec();
};

/** Seta o campo isFeatured do evento. */
export const setEventFeatured = async (
  eventId: string | Types.ObjectId,
  isFeatured: boolean
) => {
  return AcademicEventModel.findByIdAndUpdate(eventId, { isFeatured }, { new: true }).exec();
};

/**
 * Eventos em destaque públicos e publicados (paginado).
 * Apenas status válidos para exibição: upcoming, in_progress, completed.
 */
export const findFeaturedEventsPaginated = async (page = 1, limit = 10, opts?: EventQueryOpts) => {
  const skip = (page - 1) * limit;
  const query: any = {
    isFeatured: true,
    isPublished: true,
    "settings.visibility": "public",
    status: { $in: ["upcoming", "in_progress", "completed"] },
  };

  const sortObj = mapEventSortToDatabase(opts?.sort) ?? { updatedAt: -1 };

  const [events, total] = await Promise.all([
    AcademicEventModel.find(query).sort(sortObj).skip(skip).limit(limit).lean().exec(),
    AcademicEventModel.countDocuments(query).exec(),
  ]);

  return { events, total, page, limit, totalPages: Math.ceil(total / limit) };
};

function buildAvailableEventsQuery(
  opts: AvailableEventsQueryOpts | undefined,
  userObjectId: Types.ObjectId | undefined
): Record<string, any> {
  const visibilityClause = userObjectId
    ? { $or: [{ "settings.visibility": "public" }, { memberIds: userObjectId }] }
    : { "settings.visibility": "public" };

  const query: any = { ...visibilityClause };

  if (opts?.search?.trim()) {
    query.name = { $regex: opts.search.trim(), $options: "i" };
  }
  if (opts?.statuses && opts.statuses.length > 0) {
    query.status = { $in: opts.statuses };
  }
  if (opts?.isPublished !== undefined) {
    query.isPublished = opts.isPublished;
  }

  if (opts?.period) {
    const range = resolvePeriodToDateRange(opts.period);
    if (range) {
      // startDate deve existir e o evento deve cruzar o range (overlap)
      // startDate <= rangeEnd  E  (endDate >= rangeStart  OU  endDate ausente)
      query["period.startDate"] = { $nin: [null, ""], $lte: range.lte };
      if (!query.$and) query.$and = [];
      query.$and.push({
        $or: [
          { "period.endDate": { $gte: range.gte } },
          { "period.endDate": null },
          { "period.endDate": "" },
          { "period.endDate": { $exists: false } },
        ],
      });
    }
  }

  if (opts?.updatedPeriod) {
    const range = resolvePeriodToDateObjects(opts.updatedPeriod);
    if (range) {
      query.updatedAt = { $gte: range.gte, $lte: range.lte };
    }
  }

  return query;
}

/**
 * Todos os eventos públicos disponíveis para usuários autenticados (paginado).
 * Filtra apenas visibility:public. Drafts são incluídos (visibilidade controla o acesso).
 */
export const findAvailableEventsPaginated = async (
  page = 1,
  limit = 20,
  opts?: AvailableEventsQueryOpts,
  userObjectId?: Types.ObjectId
) => {
  const skip = (page - 1) * limit;
  const query = buildAvailableEventsQuery(opts, userObjectId);
  const sortObj = mapAvailableEventSort(opts?.sort);

  const [events, total] = await Promise.all([
    AcademicEventModel.find(query).sort(sortObj).skip(skip).limit(limit).lean().exec(),
    AcademicEventModel.countDocuments(query).exec(),
  ]);

  return { events, total, page, limit, totalPages: Math.ceil(total / limit) };
};

/**
 * Conta eventos disponíveis aplicando os mesmos filtros de findAvailableEventsPaginated.
 * Usado para calcular counts por categoria (all, published, draft) em paralelo.
 */
export const countAvailableEvents = async (
  opts: AvailableEventsQueryOpts | undefined,
  userObjectId: Types.ObjectId | undefined
): Promise<number> => {
  const query = buildAvailableEventsQuery(opts, userObjectId);
  return AcademicEventModel.countDocuments(query).exec();
};

/**
 * Estatísticas globais de eventos disponíveis para o header da página.
 * Retorna highlights de eventos em andamento e próximos a iniciar.
 * Não depende de filtros de listagem — sempre reflete o estado atual do sistema.
 */
export const findAvailableEventsHighlights = async (userObjectId?: Types.ObjectId) => {
  const visibilityOr = userObjectId
    ? { $or: [{ "settings.visibility": "public" }, { memberIds: userObjectId }] }
    : { "settings.visibility": "public" };

  const now = new Date();
  const today = toDateStr(now);
  const in30Days = toDateStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 30));

  const inProgressBase: any = { ...visibilityOr, status: "in_progress" };
  const startingSoonBase: any = {
    ...visibilityOr,
    status: "upcoming",
    "period.startDate": { $nin: [null, ""], $gte: today, $lte: in30Days },
  };

  // vacanciesCount: em andamento + registro aberto + (sem limite OU ainda há vagas)
  const vacanciesBase: any = {
    ...inProgressBase,
    "settings.registration.enabled": true,
  };
  if (!vacanciesBase.$and) vacanciesBase.$and = [];
  vacanciesBase.$and.push({
    $or: [
      { "settings.registration.maxParticipants": null },
      { $expr: { $lt: [{ $size: "$memberIds" }, "$settings.registration.maxParticipants"] } },
    ],
  });

  const [
    inProgressCount,
    openForRegistrationCount,
    vacanciesCount,
    inProgressThumbnailDocs,
    startingSoonCount,
    startingSoonThumbnailDocs,
  ] = await Promise.all([
    AcademicEventModel.countDocuments(inProgressBase).exec(),
    AcademicEventModel.countDocuments({ ...inProgressBase, "settings.registration.enabled": true }).exec(),
    AcademicEventModel.countDocuments(vacanciesBase).exec(),
    AcademicEventModel.find({ ...inProgressBase, "image.url": { $nin: [null, ""] } })
      .select("_id image")
      .sort({ updatedAt: -1 })
      .limit(3)
      .lean()
      .exec(),
    AcademicEventModel.countDocuments(startingSoonBase).exec(),
    AcademicEventModel.find(startingSoonBase)
      .select("_id image period")
      .sort({ "period.startDate": 1 })
      .limit(3)
      .lean()
      .exec(),
  ]);

  return {
    inProgress: {
      count: inProgressCount,
      openForRegistrationCount,
      vacanciesCount,
      thumbnails: inProgressThumbnailDocs.map((doc: any) => ({
        id: String(doc._id),
        imageUrl: (doc.image?.url as string) ?? null,
      })),
    },
    startingSoon: {
      count: startingSoonCount,
      windowDays: 30,
      thumbnails: startingSoonThumbnailDocs
        .filter((doc: any) => doc.period?.startDate)
        .map((doc: any) => ({
          id: String(doc._id),
          imageUrl: (doc.image?.url as string) ?? null,
          startDate: doc.period.startDate as string,
        })),
    },
  };
};

/**
 * Busca evento por slug para a página de visualização.
 * Retorna evento público OU evento em que o usuário é membro (independente de visibilidade).
 */
export const findAvailableEventBySlug = async (
  slug: string,
  userObjectId?: Types.ObjectId
) => {
  const visibilityClause = userObjectId
    ? { $or: [{ "settings.visibility": "public" }, { memberIds: userObjectId }] }
    : { "settings.visibility": "public" };

  return AcademicEventModel.findOne({
    slug,
    isDeleted: { $ne: true },
    ...visibilityClause,
  }).lean().exec();
};

/**
 * Eventos do usuário com period.startDate dentro de um range (sem paginação).
 * dateFrom e dateTo no formato "YYYY-MM-DD" para comparação com o campo string do banco.
 */
export const findUserEventsByDateRange = async (
  userIdentifiers: Array<string | Types.ObjectId>,
  dateFrom: string,
  dateTo: string,
  isPublished?: boolean,
) => {
  const { objectIds: cleanIdentifiers } = normalizeObjectIds(userIdentifiers);
  if (cleanIdentifiers.length === 0) return [];

  const query: any = {
    memberIds: { $in: cleanIdentifiers },
    "period.startDate": { $nin: [null, ""], $gte: dateFrom, $lte: dateTo },
  };

  if (isPublished !== undefined) {
    query.isPublished = isPublished;
  }

  return AcademicEventModel.find(query)
    .sort({ "period.startDate": 1 })
    .lean()
    .exec();
};

/**
 * Eventos do usuário sem period.startDate definido (aguardando data).
 * Ordenados por updatedAt desc. Retorna também contagem de rascunhos no mesmo conjunto.
 */
export const findUserEventsAwaitingDate = async (
  userIdentifiers: Array<string | Types.ObjectId>,
) => {
  const { objectIds: cleanIdentifiers } = normalizeObjectIds(userIdentifiers);
  if (cleanIdentifiers.length === 0) return { events: [], draftCount: 0 };

  const baseQuery: any = {
    memberIds: { $in: cleanIdentifiers },
    $or: [
      { "period.startDate": null },
      { "period.startDate": "" },
      { "period.startDate": { $exists: false } },
    ],
  };

  const [events, draftCount] = await Promise.all([
    AcademicEventModel.find(baseQuery).sort({ updatedAt: -1 }).lean().exec(),
    AcademicEventModel.countDocuments({ ...baseQuery, isPublished: false }).exec(),
  ]);

  return { events, draftCount };
};

/** Soft delete do evento via lifecycle plugin (isDeleted = true). */
export const softDeleteEvent = async (
  eventId: string | Types.ObjectId,
  deletedById?: Types.ObjectId
) => {
  const update: Record<string, unknown> = {
    isDeleted: true,
    deletedAt: new Date(),
  };
  if (deletedById) update.deletedBy = deletedById;
  return AcademicEventModel.findByIdAndUpdate(eventId, update, { new: true }).exec();
};