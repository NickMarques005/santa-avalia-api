import { PublicEventSort } from "../dtos/publicEvent.dto";

/** Quantidade de membros do evento, calculada no banco (nunca devolve o array de `memberIds`). */
export const memberCountExpr = { $size: { $ifNull: ["$memberIds", []] } };

export interface PublicEventSortSpec {
  addFields?: Record<string, unknown>;
  sort: Record<string, 1 | -1>;
  /** Só a ordenação por nome precisa de collation. */
  useCollation: boolean;
}

/**
 * `eventDate` (padrão): em andamento (início mais recente primeiro) → próximos (o mais perto primeiro)
 * → encerrados (o mais recente primeiro). Resolve o "Data: mais próximo" sem jogar encerrados
 * antigos no topo, e não depende de `$$NOW` nem de valores sentinela.
 */
export function buildPublicEventSort(sort: PublicEventSort): PublicEventSortSpec {
  switch (sort) {
    case "dateAsc":
      return { sort: { effectiveStartAt: 1, _id: 1 }, useCollation: false };
    case "dateDesc":
      return { sort: { effectiveStartAt: -1, _id: -1 }, useCollation: false };
    case "nameAsc":
      return { sort: { name: 1, _id: 1 }, useCollation: true };
    case "nameDesc":
      return { sort: { name: -1, _id: -1 }, useCollation: true };
    case "members":
      return {
        addFields: { __memberCount: memberCountExpr },
        sort: { __memberCount: -1, name: 1, _id: 1 },
        useCollation: true,
      };
    case "eventDate":
    default:
      return {
        addFields: {
          __bucket: {
            $switch: {
              branches: [
                { case: { $eq: ["$status", "in_progress"] }, then: 0 },
                { case: { $eq: ["$status", "upcoming"] }, then: 1 },
                { case: { $in: ["$status", ["closed", "completed"]] }, then: 2 },
              ],
              default: 3,
            },
          },
          // Próximos: início crescente. Demais: início decrescente (negativo no sort ascendente).
          __key: {
            $let: {
              vars: { ms: { $toLong: { $ifNull: ["$effectiveStartAt", new Date(0)] } } },
              in: {
                $cond: [{ $eq: ["$status", "upcoming"] }, "$$ms", { $multiply: [-1, "$$ms"] }],
              },
            },
          },
        },
        sort: { __bucket: 1, __key: 1, _id: 1 },
        useCollation: false,
      };
  }
}
