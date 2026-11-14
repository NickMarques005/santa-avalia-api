import { FilterQuery, Types } from "mongoose";
import { EventActivityDocument } from "@app-types/models/eventActivity.model.types";
import { EventActivityModel } from "../models/eventActivity.model";
import {
  ActivityActor,
  ActivitySeverity,
  EventActivityEntity,
  EventActivityKind,
  EventActivityResources,
  EventActivityScope,
} from "@app-types/features/activity/activity.types";
import {
  ACTIVITY_SESSION_MAX_MS,
  ACTIVITY_SESSION_WINDOW_MS,
} from "../constants/activitySession.constants";

export type CreateEventActivityData = {
  eventId: string | Types.ObjectId;
  kind: EventActivityKind;
  scope: EventActivityScope;
  message: string;
  severity: ActivitySeverity;
  entity: EventActivityEntity;
  actor?: ActivityActor;
  resources?: EventActivityResources;
};

// Write-only por enquanto — leitura (feed paginado, ActivityLastSeen) é escopo de outra etapa.
export const createEventActivity = async (data: CreateEventActivityData) => {
  const created = await EventActivityModel.create({
    ...data,
    activityType: "event",
  });
  return created.toObject();
};

export type UpsertCoalescedEventActivityData = CreateEventActivityData & {
  /** Chave de dedupe do recurso dentro do evento — ver deriveResourceKey (service). */
  resourceKey: string;
};

/**
 * Upsert atômico de uma sessão de edição coalescida (RDN "Coalescência de
 * Atividades de Edição Contínua"): busca uma sessão aberta (mesmo
 * eventId+kind+resourceKey, `sessionExpiresAt` ainda no futuro) e a
 * "bumpa" (occurrenceCount++, contributors += actor, janela renovada); se
 * não achar (primeira edição ou sessão anterior expirada), cria uma nova
 * linha/sessão. `sessionStartedAt` só é gravado no insert (`$setOnInsert`)
 * — nunca sobrescrito num bump, é a referência do teto de duração máxima.
 *
 * Computar o teto (min entre janela deslizante e `sessionStartedAt +
 * maxSessionMinutes`) exigiria um update de pipeline (aggregation) — em vez
 * disso, o teto é checado logo em seguida (`enforceSessionCap`): se este
 * bump já ultrapassou o teto, a sessão é fechada na hora (`sessionExpiresAt
 * = now`), e a PRÓXIMA edição abre uma sessão nova — efeito prático
 * idêntico, sem a complexidade de aggregation update.
 */
export const upsertCoalescedEventActivity = async (data: UpsertCoalescedEventActivityData) => {
  const now = new Date();
  const windowExpiresAt = new Date(now.getTime() + ACTIVITY_SESSION_WINDOW_MS);

  const setFields: Record<string, unknown> = {
    eventId: data.eventId,
    kind: data.kind,
    scope: data.scope,
    activityType: "event",
    resourceKey: data.resourceKey,
    resources: data.resources ?? null,
    entity: data.entity,
    message: data.message,
    severity: data.severity,
    actor: data.actor ?? null,
    sessionExpiresAt: windowExpiresAt,
  };

  const update: Record<string, unknown> = {
    $set: setFields,
    $inc: { occurrenceCount: 1 },
    $setOnInsert: { sessionStartedAt: now },
  };
  if (data.actor) {
    // Dedupe por igualdade profunda do snapshot inteiro do actor — suficiente
    // na prática (nome/avatar não mudam no meio de uma sessão de edição).
    update.$addToSet = { contributors: data.actor };
  }

  const bumped = await EventActivityModel.findOneAndUpdate(
    {
      eventId: data.eventId,
      kind: data.kind,
      resourceKey: data.resourceKey,
      sessionExpiresAt: { $gt: now },
    },
    update,
    { upsert: true, new: true },
  );

  return enforceSessionCap(bumped, now);
};

/** Fecha na hora uma sessão que, com este bump, ultrapassou o teto de duração máxima. */
const enforceSessionCap = async (doc: EventActivityDocument, now: Date) => {
  const startedAt = doc.sessionStartedAt as Date | undefined;
  if (startedAt && now.getTime() - startedAt.getTime() > ACTIVITY_SESSION_MAX_MS) {
    await EventActivityModel.updateOne({ _id: doc._id }, { $set: { sessionExpiresAt: now } });
    doc.sessionExpiresAt = now;
  }
  return doc.toObject();
};

/**
 * Leitura pontual: últimas N atividades de UM recurso (`resources.<field>`),
 * pra alimentar "Atividade recente" nas detail pages (Discipline/Project/
 * Form). Não é o feed paginado completo — isso continua fora de escopo até
 * ActivityLastSeen existir.
 */
export const findRecentEventActivitiesByResource = async (
  eventId: string | Types.ObjectId,
  resourceField: keyof EventActivityResources,
  resourceId: string,
  limit = 10,
) => {
  return EventActivityModel.find({
    eventId,
    [`resources.${resourceField}`]: resourceId,
  })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();
};

/**
 * Últimas N atividades de um conjunto de `kind`s, entre múltiplos eventos —
 * usado pelo feed "Atividade recente" de Tasks no dashboard (RecentTaskActivityCard),
 * que cruza vários eventos do usuário de uma vez (diferente da leitura por
 * recurso único acima).
 */
export const findRecentEventActivitiesForEvents = async (
  eventIds: (string | Types.ObjectId)[],
  kinds: EventActivityKind[],
  limit = 10,
) => {
  if (eventIds.length === 0) return [];
  return EventActivityModel.find({
    eventId: { $in: eventIds },
    kind: { $in: kinds },
  })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();
};

/** Atividade mais recente do evento dentre estes kinds (só o `createdAt`) — base de idempotência de avisos agregados. */
export const findLatestEventActivityOfKinds = async (eventId: string | Types.ObjectId, kinds: EventActivityKind[]) =>
  EventActivityModel.findOne({ eventId, kind: { $in: kinds } })
    .sort({ createdAt: -1 })
    .select("createdAt")
    .lean();

// =====================================================================
// Feed paginado (EditEventActivitiesPage / MyActivitiesPage) — usado via
// eventActivityQueries.service.ts. Diferente das leituras pontuais acima
// (que servem "atividade recente" de um recurso/kind específico), aqui o
// filtro é composável: escopo(s) de evento + scope opcional + busca +
// intervalo de datas + "só não lidas" (via ActivityLastSeen, resolvido no service).
// =====================================================================

export type EventActivityUnreadContext = {
  lastSeenAt: Date;
  unmarkedActivityIds: string[];
};

export type EventActivityFeedFilter = {
  eventIds: (string | Types.ObjectId)[];
  scope?: EventActivityScope;
  /** Restringe a estes kinds (ex.: feed do evento em andamento). */
  kinds?: readonly EventActivityKind[];
  search?: string;
  startDate?: Date;
  endDate?: Date;
};

/** Escapa metacaracteres de regex — busca por substring livre, sem expor regex ao cliente. */
const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const buildFeedQuery = (
  filter: EventActivityFeedFilter,
  unread?: EventActivityUnreadContext,
): FilterQuery<EventActivityDocument> => {
  const query: FilterQuery<EventActivityDocument> = { eventId: { $in: filter.eventIds } };

  if (filter.scope) query.scope = filter.scope;
  if (filter.kinds) query.kind = { $in: [...filter.kinds] };

  if (filter.search) {
    // A mensagem guarda `**nome**`: aceita a marcação entre os caracteres ("evento Feira" acha "evento **Feira**").
    query.message = { $regex: [...filter.search].map(escapeRegExp).join(String.raw`(?:\*\*)?`), $options: "i" };
  }

  if (filter.startDate || filter.endDate) {
    query.createdAt = {};
    if (filter.startDate) (query.createdAt as any).$gte = filter.startDate;
    if (filter.endDate) (query.createdAt as any).$lte = filter.endDate;
  }

  if (unread) {
    query.$or = [
      { createdAt: { $gt: unread.lastSeenAt } },
      { _id: { $in: unread.unmarkedActivityIds.filter((id) => Types.ObjectId.isValid(id)) } },
    ];
  }

  return query;
};

export const findEventActivitiesPaged = async (
  filter: EventActivityFeedFilter,
  opts: { page: number; limit: number; sort: "recent" | "oldest" },
  unread?: EventActivityUnreadContext,
) => {
  if (filter.eventIds.length === 0) return { items: [], total: 0 };

  const query = buildFeedQuery(filter, unread);
  const skip = (opts.page - 1) * opts.limit;
  const sortDir = opts.sort === "oldest" ? 1 : -1;

  const [items, total] = await Promise.all([
    EventActivityModel.find(query).sort({ createdAt: sortDir }).skip(skip).limit(opts.limit).lean(),
    EventActivityModel.countDocuments(query),
  ]);

  return { items, total };
};

export const countEventActivities = async (
  filter: EventActivityFeedFilter,
  unread?: EventActivityUnreadContext,
): Promise<number> => {
  if (filter.eventIds.length === 0) return 0;
  return EventActivityModel.countDocuments(buildFeedQuery(filter, unread));
};

/** Contagem por `scope`, para os chips/cards de filtro (ignora o próprio filtro de scope). */
export const getScopeCounts = async (
  filter: Omit<EventActivityFeedFilter, "scope">,
): Promise<{ _id: EventActivityScope; count: number }[]> => {
  if (filter.eventIds.length === 0) return [];
  const query = buildFeedQuery(filter);
  return EventActivityModel.aggregate([{ $match: query }, { $group: { _id: "$scope", count: { $sum: 1 } } }]);
};

export const findLatestActivity = async (eventIds: (string | Types.ObjectId)[]) => {
  if (eventIds.length === 0) return null;
  return EventActivityModel.findOne({ eventId: { $in: eventIds } })
    .sort({ createdAt: -1 })
    .select("createdAt")
    .lean();
};

/**
 * Conta atores distintos, dentre `memberIds` (membros ATUAIS do evento —
 * exclui atividade histórica de ex-membros), com ao menos uma atividade
 * desde `since`. Base do cálculo de engajamento semanal (CollaboratorsSection,
 * frontend); a interpretação em tier/texto fica inteiramente no frontend.
 */
export const countDistinctActiveActors = async (
  eventId: string | Types.ObjectId,
  memberIds: string[],
  since: Date,
): Promise<number> => {
  if (memberIds.length === 0) return 0;

  const result = await EventActivityModel.aggregate([
    {
      $match: {
        eventId: new Types.ObjectId(eventId),
        createdAt: { $gte: since },
        "actor.id": { $in: memberIds },
      },
    },
    { $group: { _id: "$actor.id" } },
    { $count: "count" },
  ]);

  return result[0]?.count ?? 0;
};

/** Atividades de um evento restritas a um conjunto de `scope`s (usado pela linha do tempo de recursos). */
export const findResourceScopedActivities = async (
  eventId: string | Types.ObjectId,
  scopes: EventActivityScope[],
  startDate?: Date,
) => {
  const query: FilterQuery<EventActivityDocument> = { eventId, scope: { $in: scopes } };
  if (startDate) query.createdAt = { $gte: startDate };
  return EventActivityModel.find(query).sort({ createdAt: -1 }).lean();
};
