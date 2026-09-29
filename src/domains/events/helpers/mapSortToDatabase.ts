import { GlobalSorterValue } from "@app-types/controls/sorter.types";
import { SortOrder } from "mongoose";

/**
 * Mapeia um valor de sort canônico para objeto usado pelo mongoose .sort().
 * Adapte as regras abaixo conforme sua necessidade / índices no DB.
 *
 * Sempre inclui `_id` como critério de desempate: sem ele, documentos com o
 * mesmo valor no campo de sort (ex.: updatedAt idêntico após uma edição em lote)
 * podem retornar em ordem não determinística entre requisições.
 *
 * `dateDesc`/`dateAsc` ordenam por `createdAt` — em telas de gestão (Meus Eventos,
 * Eventos Disponíveis) "mais recente" significa "o que eu criei/mexi por último",
 * não "quando o evento vai acontecer". Sort por data do evento (period.startDate)
 * é um eixo diferente e já é coberto à parte pela tela de calendário
 * (getUserEventsCalendar); se um dia for necessário na listagem paginada, deve
 * ganhar um valor de sort próprio (ex.: "eventDate") em vez de reusar dateDesc/dateAsc.
 */
export function mapEventSortToDatabase(
  sort?: string | GlobalSorterValue | undefined
): Record<string, SortOrder> | undefined {
  if (!sort) return undefined;
  const s = String(sort).trim();

  switch (s) {
    case "dateDesc":
      return { createdAt: -1, _id: -1 };
    case "dateAsc":
      return { createdAt: 1, _id: 1 };
    case "nameAsc":
      return { name: 1, _id: 1 };
    case "nameDesc":
      return { name: -1, _id: -1 };
    case "updatedAt":
      return { updatedAt: -1, _id: -1 };
    default:
      return undefined;
  }
}
