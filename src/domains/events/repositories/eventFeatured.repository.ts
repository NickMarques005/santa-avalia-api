import { AcademicEventModel } from "../models/event.model";
import { Types } from "mongoose";
import { EventQueryOpts } from "../types/event.query.types";
import { mapEventSortToDatabase } from "../helpers/mapSortToDatabase";

/** Seta o campo isFeatured do evento. */
export const setEventFeatured = async (
  eventId: string | Types.ObjectId,
  isFeatured: boolean
) => {
  return AcademicEventModel.findByIdAndUpdate(eventId, { isFeatured }, { new: true }).exec();
};

/**
 * Eventos em destaque públicos e publicados (paginado).
 * Apenas status válidos para exibição: upcoming, in_progress, completed.
 */
export const findFeaturedEventsPaginated = async (page = 1, limit = 10, opts?: EventQueryOpts) => {
  const skip = (page - 1) * limit;
  const query: any = {
    isFeatured: true,
    isPublished: true,
    "settings.visibility": { $in: ["public", "internal"] },
    status: { $in: ["upcoming", "in_progress", "completed"] },
  };

  const sortObj = mapEventSortToDatabase(opts?.sort) ?? { updatedAt: -1 };

  const [events, total] = await Promise.all([
    AcademicEventModel.find(query).sort(sortObj).skip(skip).limit(limit).lean().exec(),
    AcademicEventModel.countDocuments(query).exec(),
  ]);

  return { events, total, page, limit, totalPages: Math.ceil(total / limit) };
};
