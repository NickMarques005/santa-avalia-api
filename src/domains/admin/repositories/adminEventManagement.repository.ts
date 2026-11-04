import { Types } from "mongoose";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { escapeRegex } from "@domains/users/helpers/format.helpers";
import { EventStatus } from "@app-types/features/event/event.structure.types";

interface FindAdminEventsOpts {
  search?: string;
  status?: EventStatus;
  lifecycle?: "active" | "archived";
  skip?: number;
  limit?: number;
}

function buildAdminEventQuery({
  search,
  status,
  lifecycle,
}: Pick<FindAdminEventsOpts, "search" | "status" | "lifecycle">) {
  const query: Record<string, any> = { isDeleted: { $ne: true } };

  if (status) query.status = status;
  if (lifecycle === "active") query.isArchived = { $ne: true };
  if (lifecycle === "archived") query.isArchived = true;

  if (search && search.trim().length > 0) {
    query.name = new RegExp(escapeRegex(search.trim()), "i");
  }

  return query;
}

export const findAdminEvents = async ({
  search,
  status,
  lifecycle,
  skip = 0,
  limit = 10,
}: FindAdminEventsOpts) => {
  const query = buildAdminEventQuery({ search, status, lifecycle });
  return AcademicEventModel.find(query)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean();
};

export const countAdminEvents = async ({
  search,
  status,
  lifecycle,
}: Pick<FindAdminEventsOpts, "search" | "status" | "lifecycle">): Promise<number> => {
  const query = buildAdminEventQuery({ search, status, lifecycle });
  return AcademicEventModel.countDocuments(query).exec();
};

export const findAdminEventsByIds = async (ids: string[]) =>
  AcademicEventModel.find({ _id: { $in: ids }, isDeleted: { $ne: true } })
    .select("_id")
    .lean();

export const archiveAdminEventById = async (
  id: string,
  archivedBy?: Types.ObjectId | null,
) =>
  AcademicEventModel.findOneAndUpdate(
    { _id: id, isDeleted: { $ne: true }, isArchived: { $ne: true } },
    { $set: { isArchived: true, archivedAt: new Date(), archivedBy: archivedBy ?? null } },
    { new: true },
  ).lean();

export const unarchiveAdminEventById = async (id: string) =>
  AcademicEventModel.findOneAndUpdate(
    { _id: id, isDeleted: { $ne: true }, isArchived: true },
    { $set: { isArchived: false, archivedAt: null, archivedBy: null } },
    { new: true },
  ).lean();

/** Arquiva em lote — não exige estado prévio (idempotente por design, RDN item 4). */
export const archiveAdminEventsByIds = async (
  ids: string[],
  archivedBy?: Types.ObjectId | null,
) =>
  AcademicEventModel.updateMany(
    { _id: { $in: ids }, isDeleted: { $ne: true } },
    { $set: { isArchived: true, archivedAt: new Date(), archivedBy: archivedBy ?? null } },
  );

export const unarchiveAdminEventsByIds = async (ids: string[]) =>
  AcademicEventModel.updateMany(
    { _id: { $in: ids }, isDeleted: { $ne: true } },
    { $set: { isArchived: false, archivedAt: null, archivedBy: null } },
  );

export const softDeleteAdminEventById = async (
  id: string,
  deletedBy?: Types.ObjectId | null,
) =>
  AcademicEventModel.findOneAndUpdate(
    { _id: id, isDeleted: { $ne: true } },
    { $set: { isDeleted: true, deletedAt: new Date(), deletedBy: deletedBy ?? null } },
    { new: true },
  ).lean();

export const softDeleteAdminEventsByIds = async (
  ids: string[],
  deletedBy?: Types.ObjectId | null,
) =>
  AcademicEventModel.updateMany(
    { _id: { $in: ids }, isDeleted: { $ne: true } },
    { $set: { isDeleted: true, deletedAt: new Date(), deletedBy: deletedBy ?? null } },
  );

export const getEventManagementStats = async () => {
  const base = { isDeleted: { $ne: true } };
  const [totalEvents, archivedEvents, inProgressEvents, draftEvents] = await Promise.all([
    AcademicEventModel.countDocuments(base).exec(),
    AcademicEventModel.countDocuments({ ...base, isArchived: true }).exec(),
    AcademicEventModel.countDocuments({ ...base, status: "in_progress" }).exec(),
    AcademicEventModel.countDocuments({ ...base, status: "draft" }).exec(),
  ]);
  return {
    totalEvents,
    activeEvents: totalEvents - archivedEvents,
    archivedEvents,
    inProgressEvents,
    draftEvents,
  };
};
