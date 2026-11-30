import { Types } from "mongoose";
import { accentInsensitiveRegex } from "@utils/helpers/search/accentInsensitiveRegex.helper";
import { AcademicEventModel } from "../models/event.model";
import { EventMembershipModel } from "../models/eventMembership.model";
import { EventActivityModel } from "@domains/activities/models/eventActivity.model";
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

  const nameRegex = accentInsensitiveRegex(opts?.search);
  if (nameRegex) query.name = nameRegex;

  if (opts?.updatedPeriod) {
    const range = resolvePeriodToDateObjects(opts.updatedPeriod);
    if (range) query.updatedAt = { $gte: range.gte, $lte: range.lte };
  }

  if (opts?.isPublished !== undefined) {
    query.isPublished = opts.isPublished === false ? { $ne: true } : true;
  }

  if (opts?.editableBy) {
    const { userId, role } = opts.editableBy;
    const canEdit: Record<string, unknown>[] = [{ organizerIds: userId }];
    // O papel vira caminho de campo: só aceita nome simples.
    if (role && /^[\w-]+$/.test(role)) canEdit.push({ [`settings.roles.${role}.canEditEvent`]: true });
    query.$and = [...(query.$and ?? []), { $or: canEdit }];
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

/** Item enxuto do widget "Eventos recentes" — só o que o card mostra (nada do documento do evento). */
export interface RecentUserEventRow {
  id: string;
  name: string;
  slug: string | null;
  imageUrl: string | null;
  /** Evento em andamento (status in_progress) — o card sinaliza e oferece atalho pro live. */
  isLive: boolean;
  /** Última interação DO USUÁRIO com o evento (ISO-8601 UTC). */
  updatedAt: string;
}

/**
 * Eventos recentes do usuário = eventos de que ele participa (membro ou organizador; sem excluídos/arquivados),
 * do que ele mexeu ou em que entrou há menos tempo. A recência é a maior entre a última atividade registrada pelo
 * PRÓPRIO usuário no evento e a data em que ele entrou; sem nenhuma das duas (vínculo antigo sem auditoria), cai
 * no `updatedAt` do evento. Edição de outros membros não puxa o evento para o topo.
 */
export const findRecentEventsByUserIdentifiers = async (
  userIdentifiers: Array<string | Types.ObjectId>,
  limit = 10,
): Promise<RecentUserEventRow[]> => {
  const { objectIds: cleanIdentifiers } = normalizeObjectIds(userIdentifiers);
  if (cleanIdentifiers.length === 0) return [];

  const events = await AcademicEventModel.find({
    $or: [{ memberIds: { $in: cleanIdentifiers } }, { organizerIds: { $in: cleanIdentifiers } }],
    isDeleted: { $ne: true },
    isArchived: { $ne: true },
  })
    .select("name slug image.url status updatedAt")
    .lean()
    .exec();
  if (events.length === 0) return [];

  const eventIds = events.map((event) => event._id);
  const [joins, activities] = await Promise.all([
    EventMembershipModel.aggregate<{ _id: Types.ObjectId; at: Date }>([
      { $match: { eventId: { $in: eventIds }, userId: { $in: cleanIdentifiers } } },
      { $group: { _id: "$eventId", at: { $max: "$joinedAt" } } },
    ]),
    EventActivityModel.aggregate<{ _id: Types.ObjectId; at: Date }>([
      { $match: { eventId: { $in: eventIds }, "actor.id": { $in: cleanIdentifiers.map(String) } } },
      { $group: { _id: "$eventId", at: { $max: "$createdAt" } } },
    ]),
  ]);

  const lastInteraction = new Map<string, number>();
  for (const row of [...joins, ...activities]) {
    const key = String(row._id);
    lastInteraction.set(key, Math.max(lastInteraction.get(key) ?? 0, new Date(row.at).getTime()));
  }

  return events
    .map((event) => ({
      id: String(event._id),
      name: event.name,
      slug: event.slug ?? null,
      imageUrl: event.image?.url ?? null,
      isLive: event.status === "in_progress",
      at: lastInteraction.get(String(event._id)) ?? new Date(event.updatedAt ?? 0).getTime(),
    }))
    .sort((a, b) => b.at - a.at)
    .slice(0, limit)
    .map(({ at, ...event }) => ({ ...event, updatedAt: new Date(at).toISOString() }));
};

/**
 * Eventos "ao vivo" do usuário: publicado, em andamento, não arquivado nem excluído — só os campos que o
 * widget global precisa (o mapper de listagem carrega permissões/contagens que aqui seriam desperdício).
 */
export const findLiveEventsByUserId = async (userId: Types.ObjectId, limit = 20) =>
  AcademicEventModel.find({
    memberIds: userId,
    status: "in_progress",
    isPublished: true,
    isDeleted: { $ne: true },
    isArchived: { $ne: true },
  })
    .select("name slug status description image memberIds actualStartAt effectiveStartAt effectiveEndAt extendedEndAt location")
    .sort({ actualStartAt: -1, _id: 1 })
    .limit(limit)
    .lean()
    .exec();

/** Quantos eventos publicados (não arquivados/excluídos) do membro casam com `extra` — cards do Home. */
export const countPublishedEventsForMember = (userId: Types.ObjectId, extra: Record<string, unknown>) =>
  AcademicEventModel.countDocuments({
    memberIds: userId,
    isPublished: true,
    isDeleted: { $ne: true },
    isArchived: { $ne: true },
    ...extra,
  }).exec();

/** Primeiro evento publicado do membro que casa com `extra`, na ordem `sort` (nome no detalhe dos cards do Home). */
export const findFirstPublishedEventForMember = (
  userId: Types.ObjectId,
  extra: Record<string, unknown>,
  sort: Record<string, 1 | -1>,
) =>
  AcademicEventModel.findOne({
    memberIds: userId,
    isPublished: true,
    isDeleted: { $ne: true },
    isArchived: { $ne: true },
    ...extra,
  })
    .select("name")
    .sort(sort)
    .lean()
    .exec();

/** Eventos de `filter` (ver buildAddableEventsFilter) para o seletor "Adicionar a evento", mais recentes primeiro. */
export const findAddableEventsPaginated = async (
  filter: Record<string, unknown>,
  page = 1,
  limit = 10,
) => {
  const [events, total] = await Promise.all([
    AcademicEventModel.find(filter)
      .select("name status image period memberIds settings.registration.allowDirectAdd")
      .sort({ updatedAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean()
      .exec(),
    AcademicEventModel.countDocuments(filter).exec(),
  ]);

  return { events, total, page, limit, totalPages: Math.ceil(total / limit) };
};
