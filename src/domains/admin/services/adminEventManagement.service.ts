import {
  findAdminEvents,
  countAdminEvents,
  findAdminEventsByIds,
  archiveAdminEventById,
  unarchiveAdminEventById,
  archiveAdminEventsByIds,
  unarchiveAdminEventsByIds,
  softDeleteAdminEventById,
  softDeleteAdminEventsByIds,
  getEventManagementStats as getEventManagementStatsRepo,
} from "../repositories/adminEventManagement.repository";
import { mapToAdminEventItems } from "../helpers/adminEvent.helpers";
import { calcSkip, clampLimit } from "../helpers/adminUser.helpers";
import {
  ADMIN_EVENT_DEFAULT_PAGE_LIMIT,
  ADMIN_EVENT_MAX_PAGE_LIMIT,
} from "../constants/adminEvent.constants";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { NotFoundError } from "@utils/errors";
import {
  AdminEventItemResponseDto,
  EventManagementStatsDto,
  ListAdminEventsResponseDto,
} from "../dtos/response/adminEventManagement.dto";
import { EventStatus } from "@app-types/features/event/event.structure.types";

const listEvents = async (opts: {
  search?: string;
  page?: number;
  limit?: number;
  status?: EventStatus;
  lifecycle?: "active" | "archived";
}): Promise<ListAdminEventsResponseDto> => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = clampLimit(
    opts.limit ?? ADMIN_EVENT_DEFAULT_PAGE_LIMIT,
    ADMIN_EVENT_MAX_PAGE_LIMIT,
  );
  const skip = calcSkip(page, limit);

  const [docs, total] = await Promise.all([
    findAdminEvents({ search: opts.search, status: opts.status, lifecycle: opts.lifecycle, skip, limit }),
    countAdminEvents({ search: opts.search, status: opts.status, lifecycle: opts.lifecycle }),
  ]);

  const events = await mapToAdminEventItems(docs);

  return {
    events,
    meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
  };
};

const getEventManagementStats = async (): Promise<EventManagementStatsDto> =>
  getEventManagementStatsRepo();

const archiveEvent = async (
  id: string,
  archivedBy?: string,
): Promise<AdminEventItemResponseDto> => {
  const archivedByOid = await resolveUserObjectId(archivedBy);
  const updated = await archiveAdminEventById(id, archivedByOid);
  if (!updated) throw new NotFoundError("Evento não encontrado ou já está arquivado.");

  const [mapped] = await mapToAdminEventItems([updated]);
  return mapped;
};

const unarchiveEvent = async (id: string): Promise<AdminEventItemResponseDto> => {
  const updated = await unarchiveAdminEventById(id);
  if (!updated) throw new NotFoundError("Evento não encontrado ou já está desarquivado.");

  const [mapped] = await mapToAdminEventItems([updated]);
  return mapped;
};

const archiveManyEvents = async (
  ids: string[],
  archivedBy?: string,
): Promise<{ archivedCount: number; notFoundIds: string[] }> => {
  const existing = await findAdminEventsByIds(ids);
  const foundIds = existing.map((e: any) => String(e._id));
  const foundIdSet = new Set(foundIds);
  const notFoundIds = ids.filter((id) => !foundIdSet.has(id));

  if (foundIds.length > 0) {
    const archivedByOid = await resolveUserObjectId(archivedBy);
    await archiveAdminEventsByIds(foundIds, archivedByOid);
  }

  return { archivedCount: foundIds.length, notFoundIds };
};

const unarchiveManyEvents = async (
  ids: string[],
): Promise<{ unarchivedCount: number; notFoundIds: string[] }> => {
  const existing = await findAdminEventsByIds(ids);
  const foundIds = existing.map((e: any) => String(e._id));
  const foundIdSet = new Set(foundIds);
  const notFoundIds = ids.filter((id) => !foundIdSet.has(id));

  if (foundIds.length > 0) {
    await unarchiveAdminEventsByIds(foundIds);
  }

  return { unarchivedCount: foundIds.length, notFoundIds };
};

const removeEventToTrash = async (id: string, deletedBy?: string): Promise<void> => {
  const deletedByOid = await resolveUserObjectId(deletedBy);
  const deleted = await softDeleteAdminEventById(id, deletedByOid);
  if (!deleted) throw new NotFoundError("Evento não encontrado.");
};

const removeManyEventsToTrash = async (
  ids: string[],
  deletedBy?: string,
): Promise<{ movedCount: number; notFoundIds: string[] }> => {
  const existing = await findAdminEventsByIds(ids);
  const foundIds = existing.map((e: any) => String(e._id));
  const foundIdSet = new Set(foundIds);
  const notFoundIds = ids.filter((id) => !foundIdSet.has(id));

  if (foundIds.length > 0) {
    const deletedByOid = await resolveUserObjectId(deletedBy);
    await softDeleteAdminEventsByIds(foundIds, deletedByOid);
  }

  return { movedCount: foundIds.length, notFoundIds };
};

export const adminEventManagementService = {
  listEvents,
  getEventManagementStats,
  archiveEvent,
  unarchiveEvent,
  archiveManyEvents,
  unarchiveManyEvents,
  removeEventToTrash,
  removeManyEventsToTrash,
};
