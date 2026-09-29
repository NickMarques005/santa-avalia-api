import { Types } from "mongoose";
import { SavedEventModel } from "../models/savedEvent.model";
import { AcademicEventModel } from "../models/event.model";

/** Salva o evento pro usuário — idempotente, nunca lança erro de duplicata. */
export const saveEvent = async (userId: Types.ObjectId, eventId: Types.ObjectId) => {
  return SavedEventModel.findOneAndUpdate(
    { userId, eventId },
    { $setOnInsert: { userId, eventId } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).exec();
};

/** Remove o evento salvo do usuário — no-op se não existir. */
export const unsaveEvent = async (userId: Types.ObjectId, eventId: Types.ObjectId) => {
  return SavedEventModel.deleteOne({ userId, eventId }).exec();
};

/** True se o usuário já salvou esse evento. */
export const isEventSavedByUser = async (
  eventId: Types.ObjectId,
  userId: Types.ObjectId,
): Promise<boolean> => {
  const found = await SavedEventModel.exists({ userId, eventId });
  return !!found;
};

/**
 * Ids (como string) dos eventos, dentre `eventIds`, que o usuário já salvou —
 * usado para marcar `isSaved` em lote nas listagens (uma query por página).
 */
export const findSavedEventIdsForUser = async (
  userId: Types.ObjectId | undefined,
  eventIds: Array<Types.ObjectId | string>,
): Promise<Set<string>> => {
  if (!userId || eventIds.length === 0) return new Set();
  const rows = await SavedEventModel.find({ userId, eventId: { $in: eventIds } })
    .select("eventId")
    .lean()
    .exec();
  return new Set(rows.map((r: any) => String(r.eventId)));
};

/**
 * Lista paginada dos eventos salvos pelo usuário, ordenada por "salvos
 * recentemente" (createdAt desc). Eventos soft-deletados são filtrados no
 * join, sem exigir limpeza ativa da coleção SavedEvent (RDN §5).
 */
export const findSavedEventsPaginated = async (
  userId: Types.ObjectId,
  page = 1,
  limit = 10,
) => {
  const skip = (page - 1) * limit;

  const [savedRows, total] = await Promise.all([
    SavedEventModel.find({ userId })
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec(),
    SavedEventModel.countDocuments({ userId }).exec(),
  ]);

  const eventIds = savedRows.map((r: any) => r.eventId);
  const eventDocs = await AcademicEventModel.find({
    _id: { $in: eventIds },
    isDeleted: { $ne: true },
  })
    .lean()
    .exec();

  const eventById = new Map(eventDocs.map((doc: any) => [String(doc._id), doc]));
  // Reordena conforme a ordem de savedRows ($in não garante ordem) e descarta
  // entradas cujo evento não existe mais (deletado).
  const events = savedRows
    .map((row: any) => eventById.get(String(row.eventId)))
    .filter((doc): doc is NonNullable<typeof doc> => !!doc);

  return { events, total, page, limit, totalPages: Math.ceil(total / limit) };
};
