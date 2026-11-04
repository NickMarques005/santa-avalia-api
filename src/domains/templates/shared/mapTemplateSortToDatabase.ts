import { SortOrder } from "mongoose";

/**
 * Mapeia um sort canônico pra objeto usado pelo mongoose .sort() — mesmos
 * valores/critérios de mapDisciplineSortToDatabase (disciplinas de evento),
 * com "mostUsed" a mais (campo usageCount, exclusivo de templates via
 * generalTemplatePlugin). Compartilhado entre os 3 tipos de template
 * (disciplina/form/relatório) — todos usam o mesmo plugin, mesmos campos.
 */
export function mapTemplateSortToDatabase(sort?: string, nameField: string = "name"): Record<string, SortOrder> | undefined {
  if (!sort) return undefined;

  switch (String(sort).trim()) {
    case "dateDesc":
      return { createdAt: -1, _id: -1 };
    case "dateAsc":
      return { createdAt: 1, _id: 1 };
    case "nameDesc":
      return { [nameField]: -1, _id: -1 };
    case "nameAsc":
      return { [nameField]: 1, _id: 1 };
    case "mostUsed":
      return { usageCount: -1, _id: -1 };
    default:
      return undefined;
  }
}


/** Sorts canônicos aceitos pelos templates — fonte única para DTOs de listagem. */
export const TEMPLATE_SORT_VALUES = ["dateDesc", "dateAsc", "nameDesc", "nameAsc", "mostUsed"] as const;
