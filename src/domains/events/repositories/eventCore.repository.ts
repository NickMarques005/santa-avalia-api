import { Types } from "mongoose";
import { AcademicEventModel } from "../models/event.model";
import { AcademicEventDocument } from "@domains/events/models/event.model.types";

/** Cria evento */
export const createEvent = async (data: Partial<AcademicEventDocument>) => {
  return AcademicEventModel.create(data);
};

/** Busca evento por id (retorna documento mongoose) */
export const findEventById = async (id: string | Types.ObjectId) => {
  return AcademicEventModel.findById(id).exec();
};

/** Atualiza evento e retorna novo documento */
export const updateEvent = async (eventId: string | Types.ObjectId, updates: Partial<AcademicEventDocument>) => {
  return AcademicEventModel.findByIdAndUpdate(eventId, updates, { new: true }).exec();
};

/** Nome de cada evento em `ids` (`id -> name`) — usado pra enriquecer listagens cross-evento (ex: Meus Formulários) sem popular o evento inteiro. */
export const findEventNamesByIds = async (ids: string[]): Promise<Map<string, string>> => {
  if (ids.length === 0) return new Map();
  const events = await AcademicEventModel.find({ _id: { $in: ids } }).select("_id name").lean().exec();
  return new Map(events.map((e: any) => [String(e._id), e.name as string]));
};

/**
 * Subconjunto de `ids` cujo evento é "listado" — mesmo critério usado pra
 * decidir se um evento aparece em listagens públicas (`eventAvailable.repository.ts`):
 * não deletado, não arquivado, visibilidade `public`/`internal`. Usado pra
 * filtrar forms `type:"event"` de eventos privados fora de feeds globais
 *.
 */
export const findListedEventIds = async (ids: string[]): Promise<Set<string>> => {
  if (ids.length === 0) return new Set();
  const events = await AcademicEventModel.find({
    _id: { $in: ids },
    isDeleted: { $ne: true },
    isArchived: { $ne: true },
    "settings.visibility": { $in: ["public", "internal"] },
  })
    .select("_id")
    .lean()
    .exec();
  return new Set(events.map((e: any) => String(e._id)));
};

// ─────────────────────────────────────────────────────────────────────────
// Helpers de data/ordenação compartilhados entre eventListing e eventAvailable
// (ambos precisam resolver período relativo e o sort especial "eventDate").
// ─────────────────────────────────────────────────────────────────────────

export function toDateStr(d: Date): string {
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const da = String(d.getDate()).padStart(2, "0");
  return `${y}-${mo}-${da}`;
}

export function resolvePeriodToDateRange(period: string): { gte: string; lte: string } | null {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();

  switch (period) {
    case "thisWeek": {
      const day = now.getDay();
      const monday = new Date(y, m, d - (day === 0 ? 6 : day - 1));
      const sunday = new Date(y, m, monday.getDate() + 6);
      return { gte: toDateStr(monday), lte: toDateStr(sunday) };
    }
    case "thisMonth":
      return {
        gte: toDateStr(new Date(y, m, 1)),
        lte: toDateStr(new Date(y, m + 1, 0)),
      };
    case "next30Days": {
      const end = new Date(y, m, d + 30);
      return { gte: toDateStr(now), lte: toDateStr(end) };
    }
    case "next3Months": {
      const end = new Date(y, m + 3, d);
      return { gte: toDateStr(now), lte: toDateStr(end) };
    }
    case "lastMonth":
      return {
        gte: toDateStr(new Date(y, m - 1, 1)),
        lte: toDateStr(new Date(y, m, 0)),
      };
    case "last3Months": {
      const start = new Date(y, m - 3, d);
      return { gte: toDateStr(start), lte: toDateStr(now) };
    }
    case "thisYear":
      return {
        gte: toDateStr(new Date(y, 0, 1)),
        lte: toDateStr(new Date(y, 11, 31)),
      };
    default:
      return null;
  }
}

// Converte o range de strings "YYYY-MM-DD" para objetos Date (horário local) para filtrar campos Date do Mongoose
export function resolvePeriodToDateObjects(period: string): { gte: Date; lte: Date } | null {
  const range = resolvePeriodToDateRange(period);
  if (!range) return null;
  const gte = new Date(`${range.gte}T00:00:00`);
  const lte = new Date(`${range.lte}T23:59:59.999`);
  return { gte, lte };
}

// ~31700 anos em ms — separa passados de futuros sem precisar calcular o
// limite dinamicamente a cada query; nenhuma data real do sistema chega perto disso.
const EVENT_DATE_PAST_OFFSET_MS = 1e15;
// Maior que qualquer __sortKey de evento com data (futuro ou passado) -> sempre por último.
const EVENT_DATE_NO_DATE_SENTINEL = EVENT_DATE_PAST_OFFSET_MS * 3;

/**
 * Sort "eventDate": um valor único (sem asc/desc) que ordena por effectiveStartAt —
 * futuros (incluindo agora) do mais próximo pro mais distante, depois passados do
 * mais recente pro mais antigo, com eventos sem effectiveStartAt sempre por último.
 * Não dá pra expressar isso com um .sort() simples porque precisa de um campo
 * computado (__sortKey) combinando dois eixos (proximidade futura / recência passada)
 * em uma única ordenação ascendente — por isso via aggregation.
 */
export async function findEventsSortedByEventDate(
  query: Record<string, any>,
  skip: number,
  limit: number,
) {
  return AcademicEventModel.aggregate([
    { $match: query },
    {
      $addFields: {
        __sortKey: {
          $cond: [
            { $in: [{ $type: "$effectiveStartAt" }, ["missing", "null"]] },
            EVENT_DATE_NO_DATE_SENTINEL,
            {
              $let: {
                vars: { diffMs: { $subtract: ["$effectiveStartAt", "$$NOW"] } },
                in: {
                  $cond: [
                    { $gte: ["$$diffMs", 0] },
                    "$$diffMs",
                    { $add: [EVENT_DATE_PAST_OFFSET_MS, { $abs: "$$diffMs" }] },
                  ],
                },
              },
            },
          ],
        },
      },
    },
    { $sort: { __sortKey: 1, _id: 1 } },
    { $skip: skip },
    { $limit: limit },
    { $project: { __sortKey: 0 } },
  ]).exec();
}

/** Leituras enxutas para outros domínios (a projeção vem de quem chama). */
export const findEventsByIdsSelect = (ids: Array<string | Types.ObjectId>, select: string) =>
  AcademicEventModel.find({ _id: { $in: ids } }).select(select).lean().exec();

export const findEventByIdSelect = (id: string | Types.ObjectId, select: string) =>
  AcademicEventModel.findById(id).select(select).lean().exec();
