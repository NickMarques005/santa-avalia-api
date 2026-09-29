import { SortOrder } from "mongoose";

/**
 * Mapeia um sort canônico (dateAsc/dateDesc/nameAsc/nameDesc) para o objeto
 * usado pelo mongoose .sort(). "mostProjects" fica de fora — não é um campo
 * persistido em Discipline, é resolvido à parte em listDisciplinesService
 * cruzando com a contagem de projetos por disciplina.
 */
export function mapDisciplineSortToDatabase(
  sort?: string,
): Record<string, SortOrder> | undefined {
  if (!sort) return undefined;

  switch (String(sort).trim()) {
    case "dateDesc":
      return { createdAt: -1, _id: -1 };
    case "dateAsc":
      return { createdAt: 1, _id: 1 };
    case "nameDesc":
      return { name: -1, _id: -1 };
    case "nameAsc":
      return { name: 1, _id: 1 };
    default:
      return undefined;
  }
}
