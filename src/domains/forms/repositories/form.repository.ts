import { FormDocument, IForm } from "@domains/forms/models/form.model.types";
import { FormModel } from "../models/form.model";
import { FilterQuery, Types } from "mongoose";
import { mapFormSortToDatabase } from "../helpers/mapFormSortToDatabase";
import { buildFormAttentionClause } from "../helpers/formAttention.helper";
import { FORM_TRASH_RETENTION_MS } from "../constants/formTrash.constants";
import { computeFormContentHash } from "../../presentations/helpers/presentationFormSync.helper";
import type { FlattenMaps } from "mongoose";

export const createForm = async (
  payload: Partial<IForm> & { createdBy?: Types.ObjectId | null },
) => {
  return FormModel.create(payload);
};

export const findFormById = (id: string) =>
  FormModel.findById(id).where({ isDeleted: false });

export const findFormByIdLean = (id: string) =>
  FormModel.findById(id).where({ isDeleted: false }).lean();

export const findFormByViewToken = (viewToken: string) =>
  FormModel.findOne({ viewToken, isDeleted: false });

type FormQueryOpts = {
  search?: string;
  type?: string | null;
  eventId?: string | null;
  eventIds?: string[] | null;
  ownerId?: string | null;
  status?: string | null;
  visibility?: string | null;
  /** "Em atenção": `linkedFormIds` = forms com vínculo a projeto no evento (resolvido pelo service). */
  needsAttention?: { linkedFormIds: string[] } | null;
  ids?: string[] | null;
  /** Forms onde este usuário já participou de pelo menos uma edição. */
  editorId?: string | null;
  /** Com `status: "draft"`: inclui também os publicados com revisão aberta ("Continuando de onde você parou"). */
  withOpenRevision?: boolean | null;
  /**
   * Tudo que o usuário pode ver (`scope: "all"` de `listMyFormsService`): os próprios (`ownerId`, rascunho incluso), os
   * forms `event` dos eventos de que participa (`eventIds`) e os `visibility: "public"` + `status: "published"` de
   * qualquer dono — nunca o rascunho público de outro usuário fora dos seus eventos (o autor pode ter marcado
   * `public` antes de publicar).
   */
  visibleTo?: { ownerId: string; eventIds: string[] } | null;
  /** Catálogo público de qualquer dono (`scope: "public"`): só `visibility: "public"` + `status: "published"` — nunca rascunho. */
  publicOnly?: boolean | null;
  /**
   * Filtro de autorização para telas de importação (Import Questions): forms
   * que o requester pode "enxergar" pra reutilizar questões — os próprios
   * (`ownerId`) OU forms de eventos onde ele é membro (`eventIds`). Igual
   * `publicOrOwnedBy`, mas sem a exceção de visibilidade pública de terceiros
   * — só dono ou membro do evento, nunca form público de outro dono.
   */
  ownerIdOrEventIds?: { ownerId: string | null; eventIds: string[] } | null;
  /** Forms em que o usuário trabalhou (`scope: "worked"`): os próprios OU os `event` dos seus eventos que ele já editou. */
  workedBy?: { ownerId: string; eventIds: string[] } | null;
  /** Exclui um form específico do resultado — ex: o form atualmente aberto no Form Builder não deve aparecer como opção pra importar em si mesmo. */
  excludeId?: string | null;
};

const buildFormQuery = ({
  search = "",
  type,
  eventId,
  eventIds,
  ownerId,
  status,
  visibility,
  needsAttention,
  ids,
  editorId,
  withOpenRevision,
  visibleTo,
  publicOnly,
  ownerIdOrEventIds,
  workedBy,
  excludeId,
}: FormQueryOpts): FilterQuery<FormDocument> => {
  const query: FilterQuery<FormDocument> = { isDeleted: false };
  const andClauses: FilterQuery<FormDocument>[] = [];

  if (type) query.type = type;
  if (eventId) query.eventId = eventId;
  // `eventIds` explicitamente `[]` deve retornar zero resultados (ex: usuário
  // sem nenhum evento) — por isso checa presença do array, não o length.
  else if (eventIds) query.eventId = { $in: eventIds };
  if (ownerId) query.ownerId = ownerId;
  if (status === "draft" && withOpenRevision) {
    andClauses.push({ $or: [{ status: "draft" }, { status: "published", revisionState: { $ne: null } }] });
  } else if (status) query.status = status;
  if (visibility) query["settings.visibility"] = visibility;
  if (ids && ids.length > 0) query._id = { $in: ids };
  if (excludeId) query._id = { ...(query._id as Record<string, unknown> | undefined), $ne: excludeId };
  // Igualdade contra campo array = "contém" no Mongo — sem precisar de $elemMatch.
  if (editorId) query.editorIds = editorId;

  // "Em atenção" (ver formAttention.helper) — compõe com os outros filtros, inclusive `status`
  if (needsAttention) {
    andClauses.push(buildFormAttentionClause(needsAttention.linkedFormIds) as FilterQuery<FormDocument>);
  }

  if (publicOnly) {
    andClauses.push({ "settings.visibility": "public", status: "published" });
  }

  if (visibleTo) {
    andClauses.push({
      $or: [
        { "settings.visibility": "public", status: "published" },
        { ownerId: visibleTo.ownerId },
        { type: "event", eventId: { $in: visibleTo.eventIds } },
      ],
    });
  }

  if (workedBy) {
    andClauses.push({
      $or: [
        { ownerId: workedBy.ownerId },
        { type: "event", eventId: { $in: workedBy.eventIds }, editorIds: workedBy.ownerId },
      ],
    });
  }

  if (ownerIdOrEventIds) {
    andClauses.push({
      $or: [
        ...(ownerIdOrEventIds.ownerId ? [{ ownerId: ownerIdOrEventIds.ownerId }] : []),
        { eventId: { $in: ownerIdOrEventIds.eventIds } },
      ],
    });
  }

  if (search.trim().length > 0) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp("^" + escaped, "i");
    andClauses.push({ $or: [{ title: re }, { description: re }] });
  }

  if (andClauses.length === 1) {
    Object.assign(query, andClauses[0]);
  } else if (andClauses.length > 1) {
    query.$and = andClauses;
  }

  return query;
};

export const findForms = async ({
  sort,
  skip = 0,
  limit = 10,
  ...opts
}: FormQueryOpts & { sort?: string; skip?: number; limit?: number }) => {
  const query = buildFormQuery(opts);

  return FormModel.find(query)
    .sort(mapFormSortToDatabase(sort) ?? { updatedAt: -1, _id: -1 })
    .skip(skip)
    .limit(limit)
    .lean();
};

export const countForms = async (opts: FormQueryOpts) => {
  const query = buildFormQuery(opts);
  return FormModel.countDocuments(query).exec();
};

const FORM_STATUSES = ["draft", "published", "archived", "closed"] as const;

/** Contagem por status do mesmo recorte de `opts` (ignora `opts.status`) — chips de status da Biblioteca. */
export const countFormsByStatus = async (opts: FormQueryOpts) => {
  const counts = await Promise.all(FORM_STATUSES.map((status) => countForms({ ...opts, status })));
  return Object.fromEntries(FORM_STATUSES.map((status, i) => [status, counts[i]])) as Record<(typeof FORM_STATUSES)[number], number>;
};

/**
 * Todos os forms que batem em search/type/eventId/status, sem paginação —
 * usada só quando o sort "mostFields" está ativo: como a contagem de campos
 * não é um valor persistido, não dá pra ordenar direto na query paginada
 * (ver listFormsService).
 */
export const findAllFormsForComputedSort = async (opts: FormQueryOpts) => {
  const query = buildFormQuery(opts);
  return FormModel.find(query).lean();
};

/**
 * Feed global de formulários editados recentemente — cross-usuário e
 * cross-tipo, dentro da janela de `cutoff`. Exclui
 * arquivados sempre; privados só entram quando `uid` é dono/criador/editor
 * do form (a maioria dos forms nasce `visibility: "private"` — ver
 * DEFAULT_FORM_SETTINGS —, então excluir privados sem essa exceção deixava
 * o feed praticamente sempre vazio). A exclusão por evento privado (o privado
 * "vaza" pro form dentro dele) é feita no service, que precisa consultar o
 * model de evento. Sem `limit` — a janela de tempo já é o filtro principal,
 * e o corte final acontece no service, depois do filtro de evento privado.
 */
// `userOid`: ObjectId do documento User (já resolvido pelo service a partir
// do Firebase uid) — nunca o Firebase uid em si. `ownerId`/`createdBy`/
// `editorIds` são campos `ObjectId(ref: "User")`; passar o Firebase uid cru
// aqui faz o Mongoose tentar `cast` a string (28 chars alfanuméricos, não é
// hex de 24) para ObjectId e lançar `CastError` — 500 em toda chamada.
export const findRecentForms = async (cutoff: Date, userOid?: Types.ObjectId | null) =>
  FormModel.find({
    isDeleted: false,
    status: { $nin: ["archived", "closed"] },
    updatedAt: { $gte: cutoff },
    $or: [
      { "settings.visibility": { $ne: "private" } },
      ...(userOid ? [{ ownerId: userOid }, { createdBy: userOid }, { editorIds: userOid }] : []),
    ],
  })
    .sort({ updatedAt: -1, _id: -1 })
    .lean();

/**
 * Preview de forms por evento, top-N mais recentes por evento, numa única
 * aggregation (evita N+1 — 1 query por página de eventos, não por evento).
 * `total` sempre vem do `$group`, nunca de `forms.length` pós-slice, pra o
 * badge de contagem no folder continuar correto mesmo com o preview limitado.
 */
export const findFormsPreviewByEventIds = async (
  eventIds: string[],
  capPerEvent: number,
  excludeId?: string | null,
) => {
  if (eventIds.length === 0) return new Map<string, { items: any[]; total: number }>();
  const objectIds = eventIds.map((id) => new Types.ObjectId(id));
  const rows = await FormModel.aggregate([
    {
      $match: {
        eventId: { $in: objectIds },
        isDeleted: false,
        ...(excludeId ? { _id: { $ne: new Types.ObjectId(excludeId) } } : {}),
      },
    },
    { $sort: { updatedAt: -1, _id: -1 } },
    { $group: { _id: "$eventId", total: { $sum: 1 }, forms: { $push: "$$ROOT" } } },
    { $project: { total: 1, forms: { $slice: ["$forms", capPerEvent] } } },
  ]).exec();
  return new Map<string, { items: any[]; total: number }>(
    rows.map((r: any) => [String(r._id), { items: r.forms, total: r.total }]),
  );
};

/**
 * Busca em lote só os itens (seções/conteúdo) de forms por id, pra alimentar
 * a sidebar de Importar Questões sem trazer o form inteiro (settings/theme/
 * header). Segurança é feita AQUI, na própria query — `ownerIdOrEventIds`
 * combinado com `_id: {$in: ids}` no mesmo `buildFormQuery`, nunca um
 * `$in` desacompanhado — senão daria pra ler seções de form privado de
 * terceiro só adivinhando o id.
 */
export const findFormItemsForImport = async (
  ids: string[],
  auth: { ownerId: string | null; eventIds: string[] },
) => {
  if (ids.length === 0) return [];
  const query = buildFormQuery({ ids, ownerIdOrEventIds: auth });
  return FormModel.find(query).select("_id title description type sections header").lean();
};

/** `$addToSet` em `editorIds` — nunca remove, só acumula quem já editou. */
export const addFormEditors = async (formId: string, editorIds: Types.ObjectId[]) => {
  if (editorIds.length === 0) return;
  await FormModel.updateOne({ _id: formId }, { $addToSet: { editorIds: { $each: editorIds } } }).exec();
};

// `updates` aceita caminhos com ponto (`header.title`); `unset` remove campos (folha que o cliente apagou).
export const updateFormById = (
  id: string,
  updates: Partial<IForm> & { updatedBy?: Types.ObjectId | null } & Record<string, unknown>,
  unset: string[] = [],
) =>
  FormModel.findByIdAndUpdate(
    id,
    { $set: updates, ...(unset.length ? { $unset: Object.fromEntries(unset.map((path) => [path, ""])) } : {}) },
    { new: true },
  );

// Mover para a lixeira: a purga diária apaga de vez em `trashExpiresAt`.
export const softDeleteFormById = (id: string, deletedBy?: Types.ObjectId | null) =>
  FormModel.findByIdAndUpdate(
    id,
    {
      $set: {
        isDeleted: true,
        deletedAt: new Date(),
        deletedBy: deletedBy ?? null,
        trashExpiresAt: new Date(Date.now() + FORM_TRASH_RETENTION_MS),
      },
    },
    { new: true },
  );

// Remove o campo por completo (em vez de $set: null) — o índice esparso de
// viewToken só ignora documentos onde o campo está ausente, não onde é null.
export const unsetFormViewToken = (id: string) =>
  FormModel.findByIdAndUpdate(id, { $unset: { viewToken: "" } }, { new: true });

/** `{ _id, status }` de vários forms de uma vez — checagem de prontidão de publicação do evento (sem N+1). */
export const findFormStatusesByIds = (ids: Array<string | Types.ObjectId>) =>
  FormModel.find({ _id: { $in: ids } })
    .select("_id status title settings.evaluation.scoringMode settings.evaluation.requireManualFinalGrade")
    .lean();

export interface FormsOverviewAggregate {
  published: number;
  drafts: number;
  archived: number;
  closed: number;
  /** Publicados criados desde `weekAgo`. */
  publishedSinceWeekAgo: number;
  /** Rascunhos sem edição desde `staleBefore`. */
  staleDrafts: number;
  /** Forms `event` (qualquer status) — base das respostas; `single` não tem avaliações. */
  eventFormIds: string[];
  publishedEventFormIds: string[];
}

/**
 * Contagens do painel de "Formulários" num único aggregate, no escopo do usuário: forms `single` dele
 * (`ownerId`) + forms `event` dos eventos em que é membro (mesmo critério de `buildFormQuery`).
 */
export const aggregateFormsOverview = async (
  ownerOid: Types.ObjectId | null,
  eventIds: string[],
  weekAgo: Date,
  staleBefore: Date,
): Promise<FormsOverviewAggregate> => {
  const scope = [
    ...(ownerOid ? [{ type: "single", ownerId: ownerOid }] : []),
    { type: "event", eventId: { $in: eventIds.map((id) => new Types.ObjectId(id)) } },
  ];
  const countIf = (cond: unknown) => ({ $sum: { $cond: [cond, 1, 0] } });
  const is = (status: string) => ({ $eq: ["$status", status] });
  const idsIf = (cond: unknown) => ({ $push: { $cond: [cond, { $toString: "$_id" }, "$$REMOVE"] } });
  const isEvent = { $eq: ["$type", "event"] };

  const [row] = await FormModel.aggregate<FormsOverviewAggregate>([
    { $match: { isDeleted: false, $or: scope } },
    {
      $group: {
        _id: null,
        published: countIf(is("published")),
        drafts: countIf(is("draft")),
        archived: countIf(is("archived")),
        closed: countIf(is("closed")),
        publishedSinceWeekAgo: countIf({ $and: [is("published"), { $gte: ["$createdAt", weekAgo] }] }),
        staleDrafts: countIf({ $and: [is("draft"), { $lt: ["$updatedAt", staleBefore] }] }),
        eventFormIds: idsIf(isEvent),
        publishedEventFormIds: idsIf({ $and: [isEvent, is("published")] }),
      },
    },
  ]);

  return (
    row ?? {
      published: 0,
      drafts: 0,
      archived: 0,
      closed: 0,
      publishedSinceWeekAgo: 0,
      staleDrafts: 0,
      eventFormIds: [],
      publishedEventFormIds: [],
    }
  );
};

/** Campos que decidem quem pode ver a presença (quem está editando) de cada form. */
const findFormsPresenceAccess = async (ids: string[]) =>
  FormModel.find({ _id: { $in: ids }, isDeleted: false })
    .select("_id title type eventId ownerId createdBy editorIds")
    .lean();

/** Cópias de APRESENTAÇÃO de cada form de origem (duplicar comum também grava `originFormId`, mas é outro form). */
const findCopiesByOriginIds = async (originIds: string[]) =>
  originIds.length === 0
    ? []
    : FormModel.find({ originFormId: { $in: originIds }, type: "presentation", isDeleted: { $ne: true } })
        .select("_id originFormId")
        .lean();

/** Leituras para outros domínios — incluem forms excluídos (a avaliação guarda o vínculo mesmo assim). */
export const findFormsByIdsSelect = (ids: Array<string | Types.ObjectId>, select: string) =>
  FormModel.find({ _id: { $in: ids } }).select(select).lean().exec();

export const findFormByIdSelect = (id: string | Types.ObjectId, select: string) =>
  FormModel.findById(id).select(select).lean().exec();

export const findFormByIdAnyStateLean = (id: string | Types.ObjectId) => FormModel.findById(id).lean().exec();

/** Forms de evento não excluídos deste evento, entre os ids pedidos. */
export const findEventFormsByIds = (ids: Array<string | Types.ObjectId>, eventId: string | Types.ObjectId) =>
  FormModel.find({ _id: { $in: ids }, eventId, type: "event", isDeleted: false }).lean().exec();

/** Dos forms pedidos, os que estão com a coleta de respostas pausada por revisão. */
export const findFormsWithPausedResponses = (ids: Array<string | Types.ObjectId>) =>
  FormModel.find({ _id: { $in: ids }, "revisionState.pauseResponses": true }).select("_id revisionState.startedById").lean().exec();

export const FormRepository = {
  findStatusesByIds: findFormStatusesByIds,
  findCopiesByOriginIds,
  findPresenceAccess: findFormsPresenceAccess,
  create: createForm,
  findById: findFormById,
  findByIdLean: findFormByIdLean,
  findByViewToken: findFormByViewToken,
  findPaged: findForms,
  count: countForms,
  countByStatus: countFormsByStatus,
  aggregateOverview: aggregateFormsOverview,
  findAllForComputedSort: findAllFormsForComputedSort,
  findRecent: findRecentForms,
  findFormsPreview: findFormsPreviewByEventIds,
  findItemsForImport: findFormItemsForImport,
  addEditors: addFormEditors,
  updateById: updateFormById,
  softDeleteById: softDeleteFormById,
  unsetViewToken: unsetFormViewToken,
};

export const updateFormForCreatePresentationCopy = (copyId: string, origin: FlattenMaps<FormDocument> & Required<{ _id: Types.ObjectId; }> & { __v: number; }) =>
    FormModel.updateOne({ _id: copyId }, { $set: { originContentHash: computeFormContentHash(origin as never) } }).exec();
