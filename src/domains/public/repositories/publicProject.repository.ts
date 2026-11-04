import { Types } from "mongoose";
import { ProjectModel } from "@domains/projects/models/project.model";
import { PublicProjectSort } from "../dtos/publicProject.dto";
import {
  PUBLIC_PROJECT_BASE_FILTER,
  mapPublicProjectSort,
} from "../helpers/publicProjectQuery.helper";

/**
 * Queries da área pública de projetos. Mesma regra do repository de eventos: `.select()` é uma
 * whitelist — `groupMembers.email`/`ra`/`avatarId`, `formIds`, `evaluationIds`, `totalGrade`,
 * `createdBy`... nunca saem do banco.
 *
 * "Projeto público" = publicado (`isPublished`, que já exige formulário publicado e pesos = 100),
 * não apagado, não arquivado e com slug (projetos anteriores ao backfill ainda não têm).
 * A elegibilidade do EVENTO-pai é resolvida pelo service (`buildPublicEventFilter`).
 */

const PT_COLLATION = { locale: "pt", strength: 1 } as const;

/* ───────────────────────── Tipos de linha ───────────────────────── */

export interface PublicProjectRow {
  _id: Types.ObjectId;
  slug: string;
  name: string;
  description?: string | null;
  image?: { url?: string | null } | null;
  eventId: Types.ObjectId;
  createdAt: Date;
}

export interface PublicProjectPreviewRow {
  _id: Types.ObjectId;
  name: string;
  image?: { url?: string | null } | null;
}

export interface PublicProjectMemberRow {
  id?: string;
  name: string;
  avatar?: string | null;
  isLeader?: boolean;
}

export interface PublicProjectDetailRow extends PublicProjectRow {
  groupMembers?: PublicProjectMemberRow[];
  disciplineIds?: Types.ObjectId[];
}

const LIST_SELECT = "slug name description image.url eventId createdAt";
const DETAIL_SELECT = `${LIST_SELECT} groupMembers.id groupMembers.name groupMembers.avatar groupMembers.isLeader disciplineIds`;

/* ───────────────────────── Queries ───────────────────────── */

export const countPublicProjects = (filter: Record<string, unknown>): Promise<number> =>
  ProjectModel.countDocuments(filter).exec();

export function findPublicProjectsPage(input: {
  filter: Record<string, unknown>;
  sort: PublicProjectSort;
  skip: number;
  limit: number;
}): Promise<PublicProjectRow[]> {
  const spec = mapPublicProjectSort(input.sort);

  const query = ProjectModel.find(input.filter)
    .select(LIST_SELECT)
    .sort(spec.sort)
    .skip(input.skip)
    .limit(input.limit);
  if (spec.useCollation) query.collation(PT_COLLATION);

  return query.lean<PublicProjectRow[]>().exec();
}

/** Slug vigente primeiro; só então o histórico (o chamador compara `row.slug` com o pedido). */
export async function findPublicProjectBySlug(slug: string): Promise<PublicProjectDetailRow | null> {
  const run = (match: Record<string, unknown>) =>
    ProjectModel.findOne({ ...PUBLIC_PROJECT_BASE_FILTER, ...match })
      .select(DETAIL_SELECT)
      .lean<PublicProjectDetailRow>()
      .exec();

  return (await run({ slug })) ?? (await run({ slugHistorico: slug }));
}

/** `eventId → primeiros N projetos públicos` (mais recentes primeiro), numa única agregação. */
export async function findPublicProjectPreviewsByEventIds(
  eventIds: Types.ObjectId[],
  perEvent: number,
): Promise<Map<string, PublicProjectPreviewRow[]>> {
  if (eventIds.length === 0) return new Map();

  const rows = await ProjectModel.aggregate<{ _id: Types.ObjectId; projects: PublicProjectPreviewRow[] }>([
    { $match: { ...PUBLIC_PROJECT_BASE_FILTER, eventId: { $in: eventIds } } },
    { $sort: { createdAt: -1 } },
    {
      $group: {
        _id: "$eventId",
        projects: { $push: { _id: "$_id", name: "$name", image: { url: "$image.url" } } },
      },
    },
    { $project: { projects: { $slice: ["$projects", perEvent] } } },
  ]).exec();

  return new Map(rows.map((row) => [String(row._id), row.projects]));
}

/** Ids dos eventos que têm ao menos um projeto público (opções do filtro de eventos). */
export async function findEventIdsWithPublicProjects(): Promise<Types.ObjectId[]> {
  return ProjectModel.distinct("eventId", { ...PUBLIC_PROJECT_BASE_FILTER }).exec() as Promise<
    Types.ObjectId[]
  >;
}

/** `eventId → nº de projetos públicos`, numa única agregação (não usar `Event.projectIds`: não é mantido). */
export async function countPublicProjectsByEventIds(
  eventIds: Types.ObjectId[],
): Promise<Map<string, number>> {
  if (eventIds.length === 0) return new Map();

  const rows = await ProjectModel.aggregate<{ _id: Types.ObjectId; count: number }>([
    { $match: { ...PUBLIC_PROJECT_BASE_FILTER, eventId: { $in: eventIds } } },
    { $group: { _id: "$eventId", count: { $sum: 1 } } },
  ]).exec();

  return new Map(rows.map((row) => [String(row._id), row.count]));
}
