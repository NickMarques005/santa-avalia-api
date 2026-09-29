import { Types } from "mongoose";
import { AcademicEventModel } from "../models/event.model";

/** Soft delete do evento via lifecycle plugin (isDeleted = true). */
export const softDeleteEvent = async (
  eventId: string | Types.ObjectId,
  deletedById?: Types.ObjectId
) => {
  const update: Record<string, unknown> = {
    isDeleted: true,
    deletedAt: new Date(),
  };
  if (deletedById) update.deletedBy = deletedById;
  return AcademicEventModel.findByIdAndUpdate(eventId, update, { new: true }).exec();
};

/** Arquiva o evento. Retorna null se já estava arquivado (idempotência do caller). */
export const archiveEvent = async (
  eventId: string | Types.ObjectId,
  archivedById?: Types.ObjectId,
) => {
  return AcademicEventModel.findOneAndUpdate(
    { _id: eventId, isArchived: { $ne: true } },
    {
      $set: {
        isArchived: true,
        archivedAt: new Date(),
        archivedBy: archivedById ?? null,
      },
    },
    { new: true },
  ).exec();
};

/** Desarquiva o evento. Retorna null se já não estava arquivado (idempotência do caller). */
export const unarchiveEvent = async (eventId: string | Types.ObjectId) => {
  return AcademicEventModel.findOneAndUpdate(
    { _id: eventId, isArchived: true },
    { $set: { isArchived: false, archivedAt: null, archivedBy: null } },
    { new: true },
  ).exec();
};

/** Publica o evento. Retorna null se já estava publicado (idempotência do caller). */
export const publishEvent = async (eventId: string | Types.ObjectId) => {
  return AcademicEventModel.findOneAndUpdate(
    { _id: eventId, isPublished: { $ne: true } },
    { $set: { isPublished: true, publishedAt: new Date(), status: "upcoming" } },
    { new: true },
  ).exec();
};

/** Despublica o evento. Retorna null se já não estava publicado (idempotência do caller). */
export const unpublishEvent = async (eventId: string | Types.ObjectId) => {
  return AcademicEventModel.findOneAndUpdate(
    { _id: eventId, isPublished: true },
    { $set: { isPublished: false, publishedAt: null, status: "draft" } },
    { new: true },
  ).exec();
};
