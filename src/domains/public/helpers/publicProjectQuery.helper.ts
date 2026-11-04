import { Types } from "mongoose";
import { accentInsensitiveRegex } from "@utils/helpers/search/accentInsensitiveRegex.helper";
import { PublicProjectSort } from "../dtos/publicProject.dto";

/**
 * "Projeto público" = publicado (`isPublished`, que já exige formulário publicado e pesos = 100),
 * não apagado, não arquivado e com slug (projetos anteriores ao backfill ainda não têm).
 * A elegibilidade do EVENTO-pai é resolvida pelo service (`buildPublicEventFilter`).
 */
export const PUBLIC_PROJECT_BASE_FILTER = {
  isPublished: true,
  isDeleted: { $ne: true },
  isArchived: { $ne: true },
  slug: { $type: "string" },
};

export interface BuildPublicProjectFilterInput {
  /** Eventos elegíveis (já filtrados por visibilidade e `display.showProjects`). */
  eventIds: Types.ObjectId[];
  search?: string;
  /** Eventos elegíveis cujo NOME casa com a busca — a busca também acha projetos pelo nome do evento. */
  searchEventIds?: Types.ObjectId[];
  /** Só projetos que têm esta disciplina. */
  disciplineId?: Types.ObjectId;
}

export function buildPublicProjectFilter({
  eventIds,
  search,
  searchEventIds = [],
  disciplineId,
}: BuildPublicProjectFilterInput): Record<string, unknown> {
  const filter: Record<string, unknown> = {
    ...PUBLIC_PROJECT_BASE_FILTER,
    eventId: { $in: eventIds },
  };

  if (disciplineId) filter.disciplineIds = disciplineId;

  const regex = accentInsensitiveRegex(search);
  if (regex) {
    filter.$or = [
      { name: regex },
      { description: regex },
      ...(searchEventIds.length > 0 ? [{ eventId: { $in: searchEventIds } }] : []),
    ];
  }

  return filter;
}

/**
 * Notas (`gradeDesc/gradeAsc`) ordenam por `Project.totalGrade` (nota final denormalizada). O service só deixa chegar
 * aqui quando a lista é de UM evento com resultados publicados (`canSortPublicProjectsByGrade`); nos demais faz o
 * fallback para `dateDesc`. Sem nota (`null`) o MongoDB põe por último em `gradeDesc` e primeiro em `gradeAsc`.
 */
export function mapPublicProjectSort(sort: PublicProjectSort): {
  sort: Record<string, 1 | -1>;
  useCollation: boolean;
} {
  switch (sort) {
    case "gradeDesc":
      return { sort: { totalGrade: -1, name: 1, _id: 1 }, useCollation: true };
    case "gradeAsc":
      return { sort: { totalGrade: 1, name: 1, _id: 1 }, useCollation: true };
    case "dateAsc":
      return { sort: { createdAt: 1, _id: 1 }, useCollation: false };
    case "nameAsc":
      return { sort: { name: 1, _id: 1 }, useCollation: true };
    case "nameDesc":
      return { sort: { name: -1, _id: -1 }, useCollation: true };
    case "dateDesc":
    default:
      return { sort: { createdAt: -1, _id: -1 }, useCollation: false };
  }
}
