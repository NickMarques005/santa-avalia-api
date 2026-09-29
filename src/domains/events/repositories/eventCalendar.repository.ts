import { Types } from "mongoose";
import { AcademicEventModel } from "../models/event.model";
import { normalizeObjectIds } from "@utils/helpers/convert/normalizeObjectIds.helper";

/**
 * Eventos do usuário com period.startDate dentro de um range (sem paginação).
 * dateFrom e dateTo no formato "YYYY-MM-DD" para comparação com o campo string do banco.
 */
export const findUserEventsByDateRange = async (
  userIdentifiers: Array<string | Types.ObjectId>,
  dateFrom: string,
  dateTo: string,
  isPublished?: boolean,
) => {
  const { objectIds: cleanIdentifiers } = normalizeObjectIds(userIdentifiers);
  if (cleanIdentifiers.length === 0) return [];

  const query: any = {
    memberIds: { $in: cleanIdentifiers },
    isDeleted: { $ne: true },
    "period.startDate": { $nin: [null, ""], $gte: dateFrom, $lte: dateTo },
  };

  if (isPublished !== undefined) {
    query.isPublished = isPublished;
  }

  return AcademicEventModel.find(query)
    .sort({ "period.startDate": 1 })
    .lean()
    .exec();
};

/**
 * Conta eventos do usuário dentro do range de datas aplicando o mesmo filtro base de
 * findUserEventsByDateRange. Usado para calcular counts por categoria (all/published/draft)
 * em paralelo, independente do filtro isPublished ativo na listagem.
 */
export const countUserEventsByDateRange = async (
  userIdentifiers: Array<string | Types.ObjectId>,
  dateFrom: string,
  dateTo: string,
  isPublished?: boolean,
): Promise<number> => {
  const { objectIds: cleanIdentifiers } = normalizeObjectIds(userIdentifiers);
  if (cleanIdentifiers.length === 0) return 0;

  const query: any = {
    memberIds: { $in: cleanIdentifiers },
    isDeleted: { $ne: true },
    "period.startDate": { $nin: [null, ""], $gte: dateFrom, $lte: dateTo },
  };

  if (isPublished !== undefined) {
    query.isPublished = isPublished;
  }

  return AcademicEventModel.countDocuments(query).exec();
};

/**
 * Eventos do usuário sem period.startDate definido (aguardando data).
 * Ordenados por updatedAt desc. Retorna também contagem de rascunhos no mesmo conjunto.
 */
export const findUserEventsAwaitingDate = async (
  userIdentifiers: Array<string | Types.ObjectId>,
) => {
  const { objectIds: cleanIdentifiers } = normalizeObjectIds(userIdentifiers);
  if (cleanIdentifiers.length === 0) return { events: [], draftCount: 0 };

  const baseQuery: any = {
    memberIds: { $in: cleanIdentifiers },
    isDeleted: { $ne: true },
    $or: [
      { "period.startDate": null },
      { "period.startDate": "" },
      { "period.startDate": { $exists: false } },
    ],
  };

  const [events, draftCount] = await Promise.all([
    AcademicEventModel.find(baseQuery).sort({ updatedAt: -1 }).lean().exec(),
    AcademicEventModel.countDocuments({ ...baseQuery, isPublished: false }).exec(),
  ]);

  return { events, draftCount };
};
