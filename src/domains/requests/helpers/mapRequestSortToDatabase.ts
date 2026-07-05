import { RequestSortType } from "../types/request.local.types";
import { SortOrder } from "mongoose";

export function mapRequestSortToDatabase(
  sort?: RequestSortType,
): Record<string, SortOrder> {
  switch (sort) {
    case "dateAsc":
      return { createdAt: 1 };
    case "nameAsc":
      return { requesterName: 1 };
    case "nameDesc":
      return { requesterName: -1 };
    case "priorityDesc":
      return { priorityOrder: -1 };
    case "priorityAsc":
      return { priorityOrder: 1 };
    case "dateDesc":
    default:
      return { createdAt: -1 };
  }
}
