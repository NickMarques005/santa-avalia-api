import { PublicDisciplineItem } from "../dtos/publicEvent.dto";
import {
  PublicEvaluationsAccess,
  PublicGroupMember,
  PublicProjectDetails,
  PublicProjectEvaluation,
  PublicProjectEventRef,
  PublicProjectItem,
} from "../dtos/publicProject.dto";
import {
  PublicProjectDetailRow,
  PublicProjectMemberRow,
  PublicProjectRow,
} from "../repositories/publicProject.repository";
import { PublicProjectResult } from "./publicResults.helper";
import { toIsoString } from "./publicEventMapper.helper";

/**
 * Mappers de saída da área pública de projetos — whitelist campo a campo. O integrante expõe só
 * `id`, `name`, `avatarUrl` e `isLeader`: e-mail e RA são dado pessoal e NUNCA saem daqui.
 */

export interface PublicDisciplineSource {
  _id: unknown;
  name: string;
  description?: string | null;
  image?: { url?: string | null } | null;
}

export function mapPublicProjectItem(
  row: PublicProjectRow,
  event: { slug: string; name: string },
  result?: PublicProjectResult,
): PublicProjectItem {
  return {
    id: String(row._id),
    slug: row.slug,
    name: row.name,
    description: row.description ? row.description : null,
    avatarUrl: row.image?.url ?? null,
    eventSlug: event.slug,
    eventName: event.name,
    createdAt: toIsoString(row.createdAt) ?? new Date(0).toISOString(),
    // Sem resultados publicados o `result` não vem e os campos saem `null`.
    avgGrade: result?.avgGrade ?? null,
    evaluationsCount: result?.evaluationsCount ?? null,
    maxScore: result?.maxScore ?? null,
  };
}

export function mapPublicGroupMember(
  member: PublicProjectMemberRow,
  projectId: string,
  index: number,
): PublicGroupMember {
  return {
    id: member.id ?? `${projectId}-${index}`,
    name: member.name,
    avatarUrl: member.avatar ? member.avatar : null,
    isLeader: member.isLeader === true,
  };
}

export function mapPublicProjectDiscipline(discipline: PublicDisciplineSource): PublicDisciplineItem {
  return {
    id: String(discipline._id),
    name: discipline.name,
    description: discipline.description ? discipline.description : null,
    avatarUrl: discipline.image?.url ?? null,
  };
}

export interface MapPublicProjectDetailsContext {
  canonicalSlug: string;
  event: PublicProjectEventRef;
  disciplines: PublicDisciplineSource[];
  result?: PublicProjectResult;
  /** Já filtradas pela visibilidade (publicação, `feedbackVisibleToPublic`, autor, anonimato). */
  evaluations?: PublicProjectEvaluation[];
  /** Motivo do estado da lista (ver `resolveEvaluationVisibility`). */
  evaluationsAccess: PublicEvaluationsAccess;
  awards?: PublicProjectDetails["awards"];
}

export function mapPublicProjectDetails(
  row: PublicProjectDetailRow,
  ctx: MapPublicProjectDetailsContext,
): PublicProjectDetails {
  const projectId = String(row._id);

  return {
    ...mapPublicProjectItem(row, ctx.event, ctx.result),
    canonicalSlug: ctx.canonicalSlug,
    event: { slug: ctx.event.slug, name: ctx.event.name, avatarUrl: ctx.event.avatarUrl ?? null },
    disciplines: ctx.disciplines.map(mapPublicProjectDiscipline),
    groupMembers: (row.groupMembers ?? []).map((member, index) =>
      mapPublicGroupMember(member, projectId, index),
    ),
    evaluations: ctx.evaluations ?? [],
    evaluationsAccess: ctx.evaluationsAccess,
    awards: ctx.awards ?? [],
  };
}
