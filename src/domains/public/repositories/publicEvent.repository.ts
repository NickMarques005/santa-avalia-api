import { PipelineStage, Types } from "mongoose";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { UserModel } from "@domains/users/models/user.model";
import { EventDisplaySettings } from "@app-types/features/event/event.settings.types";
import { EventLocation, EventStatus } from "@app-types/features/event/event.structure.types";
import { EventPeriod } from "@app-types/features/period/period.types";
import { PublicEventSort } from "../dtos/publicEvent.dto";
import { buildPublicEventSort, memberCountExpr } from "../helpers/publicEventSort.helper";

/**
 * Queries da área pública de eventos. Regra deste arquivo: TODO `$project` é uma whitelist —
 * campos internos (`settings.roles`, `memberIds`, `lifecycle`, `createdBy`...) nunca saem do banco.
 * O filtro de visibilidade vem pronto de `buildPublicEventFilter`.
 */

/** Ordenação por nome ignora acento/caixa ("Ágata" ao lado de "Agatha"). */
const PT_COLLATION = { locale: "pt", strength: 1 } as const;

/** Teto de eventos carregados de uma vez para resolver filtros/busca de projetos (poucas centenas no máximo). */
export const PUBLIC_EVENT_REFS_CAP = 500;

/* ───────────────────────── Tipos de linha ───────────────────────── */

export interface PublicEventListRow {
  _id: Types.ObjectId;
  slug: string;
  name: string;
  shortDescription?: string | null;
  image?: { url?: string | null } | null;
  status: EventStatus;
  effectiveStartAt?: Date | null;
  effectiveEndAt?: Date | null;
  extendedEndAt?: Date | null;
  location?: { name?: string | null } | null;
  memberCount: number;
  /** Primeiros membros (3 na listagem; 8 no detalhe) — só ids, as pessoas saem de `findPublicPeople`. */
  memberPreviewIds?: Types.ObjectId[];
  display?: EventDisplaySettings | null;
}

/** Publicação de resultados e o que as configurações do evento permitem exibir das avaliações. */
export interface PublicEventResultsRow {
  resultsPublishedAt?: Date | null;
  rankFrozenAt?: Date | null;
  evaluation?: PublicEventEvaluationFlags | null;
}

export interface PublicEventEvaluationFlags {
  anonymous?: boolean | null;
  feedbackVisibleToPublic?: boolean | null;
  showGradesToPublic?: boolean | null;
}

export interface PublicEventDetailRow extends PublicEventListRow, PublicEventResultsRow {
  description?: string | null;
  period?: EventPeriod | null;
  location?: EventLocation | null;
  organizerIds: Types.ObjectId[];
  memberPreviewIds: Types.ObjectId[];
}

/** Referência leve de evento (combobox, filtros e vínculo de projeto → evento). */
export interface PublicEventRefRow {
  _id: Types.ObjectId;
  slug: string;
  name: string;
  image?: { url?: string | null } | null;
  status: EventStatus;
  display?: EventDisplaySettings | null;
  resultsPublishedAt?: Date | null;
  rankFrozenAt?: Date | null;
  evaluation?: PublicEventEvaluationFlags | null;
}

export interface PublicPersonRow {
  _id: Types.ObjectId;
  name: string;
  username?: string | null;
  avatar?: string | null;
}

/* ───────────────────────── Projeções (whitelist) ───────────────────────── */

const LIST_PROJECTION = {
  _id: 1,
  slug: 1,
  name: 1,
  shortDescription: 1,
  "image.url": 1,
  status: 1,
  effectiveStartAt: 1,
  effectiveEndAt: 1,
  extendedEndAt: 1,
  "location.name": 1,
  memberCount: memberCountExpr,
  memberPreviewIds: { $slice: [{ $ifNull: ["$memberIds", []] }, 3] },
  display: "$settings.display",
};

/** Só o instante da publicação/congelamento e 2 flags de exibição — nada de `settings` inteiro nem de `lifecycle` inteiro. */
const RESULTS_PROJECTION = {
  resultsPublishedAt: "$lifecycle.resultsPublishedAt",
  rankFrozenAt: "$lifecycle.rankFrozenAt",
  evaluation: {
    anonymous: "$settings.evaluation.anonymous",
    feedbackVisibleToPublic: "$settings.evaluation.feedbackVisibleToPublic",
    showGradesToPublic: "$settings.evaluation.showGradesToPublic",
  },
};

const DETAIL_PROJECTION = {
  _id: 1,
  slug: 1,
  name: 1,
  shortDescription: 1,
  description: 1,
  period: 1,
  location: 1,
  "image.url": 1,
  status: 1,
  effectiveStartAt: 1,
  effectiveEndAt: 1,
  extendedEndAt: 1,
  memberCount: memberCountExpr,
  organizerIds: { $slice: [{ $ifNull: ["$organizerIds", []] }, 10] },
  memberPreviewIds: { $slice: [{ $ifNull: ["$memberIds", []] }, 8] },
  display: "$settings.display",
  ...RESULTS_PROJECTION,
};

const REF_PROJECTION = {
  _id: 1,
  slug: 1,
  name: 1,
  "image.url": 1,
  status: 1,
  display: "$settings.display",
  ...RESULTS_PROJECTION,
};

/* ───────────────────────── Queries ───────────────────────── */

export const countPublicEvents = (filter: Record<string, unknown>): Promise<number> =>
  AcademicEventModel.countDocuments(filter).exec();

export async function findPublicEventsPage(input: {
  filter: Record<string, unknown>;
  sort: PublicEventSort;
  skip: number;
  limit: number;
}): Promise<PublicEventListRow[]> {
  const spec = buildPublicEventSort(input.sort);

  const pipeline: PipelineStage[] = [{ $match: input.filter }];
  if (spec.addFields) pipeline.push({ $addFields: spec.addFields });
  pipeline.push(
    { $sort: spec.sort },
    { $skip: input.skip },
    { $limit: input.limit },
    { $project: LIST_PROJECTION },
  );

  const aggregate = AcademicEventModel.aggregate<PublicEventListRow>(pipeline);
  if (spec.useCollation) aggregate.collation(PT_COLLATION);
  return aggregate.exec();
}

/**
 * Detalhe por slug. Procura primeiro o slug vigente e, só se não achar, o histórico
 * (`slugHistorico`) — o chamador compara `row.slug` com o pedido para devolver o `canonicalSlug`.
 */
export async function findPublicEventBySlug(
  slug: string,
  filter: Record<string, unknown>,
): Promise<PublicEventDetailRow | null> {
  const run = async (match: Record<string, unknown>) => {
    const rows = await AcademicEventModel.aggregate<PublicEventDetailRow>([
      { $match: { ...filter, ...match } },
      { $limit: 1 },
      { $project: DETAIL_PROJECTION },
    ]).exec();
    return rows[0] ?? null;
  };

  return (await run({ slug })) ?? (await run({ slugHistorico: slug }));
}

export async function findPublicEventRefById(
  id: Types.ObjectId,
  filter: Record<string, unknown>,
): Promise<PublicEventRefRow | null> {
  const rows = await AcademicEventModel.aggregate<PublicEventRefRow>([
    { $match: { ...filter, _id: id } },
    { $limit: 1 },
    { $project: REF_PROJECTION },
  ]).exec();
  return rows[0] ?? null;
}

/** Eventos mais recentes primeiro — usado nas opções do combobox e para resolver filtros de projeto. */
export function findPublicEventRefs(input: {
  filter: Record<string, unknown>;
  skip?: number;
  limit?: number;
  sort?: Record<string, 1 | -1>;
}): Promise<PublicEventRefRow[]> {
  return AcademicEventModel.aggregate<PublicEventRefRow>([
    { $match: input.filter },
    { $sort: input.sort ?? { effectiveStartAt: -1, _id: -1 } },
    { $skip: input.skip ?? 0 },
    { $limit: input.limit ?? PUBLIC_EVENT_REFS_CAP },
    { $project: REF_PROJECTION },
  ]).exec();
}

/** Ids das pessoas do evento — organizadores primeiro e sem repetir (o organizador também consta em `memberIds`). */
export async function findPublicEventPersonIds(eventId: Types.ObjectId): Promise<Types.ObjectId[]> {
  const row = await AcademicEventModel.findById(eventId)
    .select("organizerIds memberIds")
    .lean<{ organizerIds?: Types.ObjectId[]; memberIds?: Types.ObjectId[] }>()
    .exec();
  const unique = new Map<string, Types.ObjectId>();
  for (const id of [...(row?.organizerIds ?? []), ...(row?.memberIds ?? [])]) {
    if (!unique.has(String(id))) unique.set(String(id), id);
  }
  return Array.from(unique.values());
}

/** Pessoas exibíveis: sem apagados/anonimizados e só nome, username e avatar. */
export async function findPublicPeople(
  ids: Types.ObjectId[],
): Promise<Map<string, PublicPersonRow>> {
  if (ids.length === 0) return new Map();

  const users = await UserModel.find({
    _id: { $in: ids },
    isDeleted: { $ne: true },
    isAnonymized: { $ne: true },
  })
    .select("name username avatar")
    .lean<PublicPersonRow[]>()
    .exec();

  return new Map(users.map((user) => [String(user._id), user]));
}
