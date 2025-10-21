import { GlobalSorterValue } from "@app-types/controls/sorter.types";
import { SortOrder } from "mongoose";

/**
 * Mapeia um valor de sort canônico para objeto usado pelo mongoose .sort().
 * Adapte as regras abaixo conforme sua necessidade / índices no DB.
 */
export function mapEventSortToDatabase(
  sort?: string | GlobalSorterValue | undefined
): Record<string, SortOrder> | undefined {
  if (!sort) return undefined;
  const s = String(sort).trim();

  switch (s) {
    case "recent":
    case "created_at":
      return { createdAt: -1 };
    case "oldest":
      return { createdAt: 1 };
    case "name_asc":
      return { name: 1 };
    case "name_desc":
      return { name: -1 };
    case "updated_at":
      return { updatedAt: -1 };
    default:
      return undefined;
  }
}
