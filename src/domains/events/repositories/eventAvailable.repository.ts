import { PipelineStage, SortOrder, Types } from "mongoose";
import { AcademicEventModel } from "../models/event.model";
import { SavedEventModel } from "../models/savedEvent.model";
import { AvailableEventsQueryOpts } from "../types/event.query.types";
import {
  findEventsSortedByEventDate,
  resolvePeriodToDateObjects,
  resolvePeriodToDateRange,
  toDateStr,
} from "./eventCore.repository";

/**
 * dateDesc/dateAsc ordenam por createdAt — mesmo critério de "Meus Eventos"
 * (mapEventSortToDatabase). "Mais recente" aqui é "adicionado à plataforma
 * há menos tempo", não "acontece em breve"; isso evita ambiguidade com o
 * eixo de data do evento, que pertence a uma tela de calendário/destaques.
 */
function mapAvailableEventSort(sort?: string): Record<string, SortOrder> {
  switch (sort) {
    case "dateAsc":  return { createdAt: 1, _id: 1 };
    case "nameAsc":  return { name: 1, _id: 1 };
    case "nameDesc": return { name: -1, _id: -1 };
    default:         return { createdAt: -1, _id: -1 }; // dateDesc padrão
  }
}

/** Ids dos eventos salvos pelo usuário — usado por savedOnly e pelo sort mostSaved. */
async function resolveSavedEventIds(
  opts: AvailableEventsQueryOpts | undefined,
  userObjectId: Types.ObjectId | undefined,
): Promise<Types.ObjectId[] | undefined> {
  if (!opts?.savedOnly) return undefined;
  if (!userObjectId) return [];
  const rows = await SavedEventModel.find({ userId: userObjectId })
    .select("eventId")
    .lean()
    .exec();
  return rows.map((r: any) => r.eventId);
}

function buildAvailableEventsQuery(
  opts: AvailableEventsQueryOpts | undefined,
  userObjectId: Types.ObjectId | undefined,
  savedEventIds?: Types.ObjectId[],
): Record<string, any> {
  // "listado" = public ou internal (ambos aparecem pra qualquer autenticado);
  // unlisted/private ficam de fora daqui — só acessíveis por link/id direto.
  const listedVisibility = { "settings.visibility": { $in: ["public", "internal"] } };
  const visibilityClause = userObjectId
    ? { $or: [listedVisibility, { memberIds: userObjectId }] }
    : listedVisibility;

  const query: any = {
    isDeleted: { $ne: true },
    isArchived: { $ne: true },
    ...visibilityClause,
  };

  if (opts?.savedOnly) {
    query._id = { $in: savedEventIds ?? [] };
  }

  if (opts?.search?.trim()) {
    query.name = { $regex: opts.search.trim(), $options: "i" };
  }
  if (opts?.status) {
    query.status = opts.status;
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
  const savedEventIds = await resolveSavedEventIds(opts, userObjectId);
  const query = buildAvailableEventsQuery(opts, userObjectId, savedEventIds);

  if (opts?.sort === "mostSaved") {
    const [events, totalResult] = await Promise.all([
      findEventsSortedByMostSaved(query, skip, limit),
      AcademicEventModel.countDocuments(query).exec(),
    ]);
    return { events, total: totalResult, page, limit, totalPages: Math.ceil(totalResult / limit) };
  }

  const [events, total] = await Promise.all([
    opts?.sort === "eventDate"
      ? findEventsSortedByEventDate(query, skip, limit)
      : AcademicEventModel.find(query).sort(mapAvailableEventSort(opts?.sort)).skip(skip).limit(limit).lean().exec(),
    AcademicEventModel.countDocuments(query).exec(),
  ]);

  return { events, total, page, limit, totalPages: Math.ceil(total / limit) };
};

/**
 * Sort "mais salvos" (aba pública de AvailableEvents) — savedCount é
 * calculado via $lookup na coleção de SavedEvent e usado só como chave de
 * ordenação dentro do pipeline, nunca serializado na resposta (RDN — não
 * expor contagem exata de salvos no card).
 */
async function findEventsSortedByMostSaved(
  query: Record<string, any>,
  skip: number,
  limit: number,
) {
  const pipeline: PipelineStage[] = [
    { $match: query },
    {
      $lookup: {
        from: SavedEventModel.collection.name,
        localField: "_id",
        foreignField: "eventId",
        as: "_savedBy",
      },
    },
    { $addFields: { _savedCount: { $size: "$_savedBy" } } },
    { $project: { _savedBy: 0 } },
    { $sort: { _savedCount: -1, _id: -1 } },
    { $skip: skip },
    { $limit: limit },
  ];
  return AcademicEventModel.aggregate(pipeline).exec();
}

/**
 * Conta eventos disponíveis aplicando os mesmos filtros de findAvailableEventsPaginated.
 * Usado para calcular counts por categoria (all, published, draft) em paralelo.
 */
export const countAvailableEvents = async (
  opts: AvailableEventsQueryOpts | undefined,
  userObjectId: Types.ObjectId | undefined
): Promise<number> => {
  const savedEventIds = await resolveSavedEventIds(opts, userObjectId);
  const query = buildAvailableEventsQuery(opts, userObjectId, savedEventIds);
  return AcademicEventModel.countDocuments(query).exec();
};

/**
 * Estatísticas globais de eventos disponíveis para o header da página.
 * Retorna highlights de eventos em andamento e próximos a iniciar.
 * Não depende de filtros de listagem — sempre reflete o estado atual do sistema.
 */
export const findAvailableEventsHighlights = async (userObjectId?: Types.ObjectId) => {
  const listedVisibility = { "settings.visibility": { $in: ["public", "internal"] } };
  const visibilityOr = {
    isDeleted: { $ne: true },
    isArchived: { $ne: true },
    ...(userObjectId
      ? { $or: [listedVisibility, { memberIds: userObjectId }] }
      : listedVisibility),
  };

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
