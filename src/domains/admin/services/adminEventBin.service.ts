import {
  findBinEvents,
  countBinEvents,
  findBinEventsByIds,
  restoreBinEventById,
  restoreBinEventsByIds,
  restoreAllBinEvents,
  permanentDeleteEventById,
  permanentDeleteEventsByIds,
  permanentDeleteAllBinEvents,
} from "../repositories/adminEventBin.repository";
import { mapToAdminEventItems, mapToBinEventItems } from "../helpers/adminEvent.helpers";
import { calcSkip, clampLimit } from "../helpers/adminUser.helpers";
import {
  ADMIN_EVENT_DEFAULT_PAGE_LIMIT,
  ADMIN_EVENT_MAX_PAGE_LIMIT,
} from "../constants/adminEvent.constants";
import { NotFoundError } from "@utils/errors";
import { ListBinEventsResponseDto } from "../dtos/response/adminEventBin.dto";
import { AdminEventItemResponseDto } from "../dtos/response/adminEventManagement.dto";

const listBinEvents = async (opts: {
  search?: string;
  page?: number;
  limit?: number;
}): Promise<ListBinEventsResponseDto> => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = clampLimit(
    opts.limit ?? ADMIN_EVENT_DEFAULT_PAGE_LIMIT,
    ADMIN_EVENT_MAX_PAGE_LIMIT,
  );
  const skip = calcSkip(page, limit);

  const [docs, total] = await Promise.all([
    findBinEvents({ search: opts.search, skip, limit }),
    countBinEvents({ search: opts.search }),
  ]);

  const events = await mapToBinEventItems(docs);

  return {
    events,
    meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
  };
};

const restoreEvent = async (id: string): Promise<AdminEventItemResponseDto> => {
  const restored = await restoreBinEventById(id);
  if (!restored) throw new NotFoundError("Evento não encontrado na lixeira.");

  const [mapped] = await mapToAdminEventItems([restored]);
  return mapped;
};

const restoreManyEvents = async (
  ids: string[],
): Promise<{ restoredCount: number; notFoundIds: string[] }> => {
  const existing = await findBinEventsByIds(ids);
  const foundIds = existing.map((e: any) => String(e._id));
  const foundIdSet = new Set(foundIds);
  const notFoundIds = ids.filter((id) => !foundIdSet.has(id));

  if (foundIds.length > 0) {
    await restoreBinEventsByIds(foundIds);
  }

  return { restoredCount: foundIds.length, notFoundIds };
};

const restoreAllEvents = async (): Promise<{ restoredCount: number }> => {
  const result = await restoreAllBinEvents();
  return { restoredCount: result.modifiedCount };
};

const permanentDeleteEvent = async (id: string): Promise<void> => {
  const deleted = await permanentDeleteEventById(id);
  if (!deleted) throw new NotFoundError("Evento não encontrado na lixeira.");
};

const permanentDeleteManyEvents = async (
  ids: string[],
): Promise<{ deletedCount: number; notFoundIds: string[] }> => {
  const existing = await findBinEventsByIds(ids);
  const foundIds = existing.map((e: any) => String(e._id));
  const foundIdSet = new Set(foundIds);
  const notFoundIds = ids.filter((id) => !foundIdSet.has(id));

  if (foundIds.length > 0) {
    await permanentDeleteEventsByIds(foundIds);
  }

  return { deletedCount: foundIds.length, notFoundIds };
};

const emptyBin = async (): Promise<{ deletedCount: number }> => {
  const deleted = await permanentDeleteAllBinEvents();
  return { deletedCount: deleted.length };
};

export const adminEventBinService = {
  listBinEvents,
  restoreEvent,
  restoreManyEvents,
  restoreAllEvents,
  permanentDeleteEvent,
  permanentDeleteManyEvents,
  emptyBin,
};
