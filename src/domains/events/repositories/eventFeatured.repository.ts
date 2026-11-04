import { AcademicEventModel } from "../models/event.model";
import { Types } from "mongoose";
import { buildFeaturedFilter, compareFeatured } from "../helpers/eventFeaturedRules.helper";

/** Seta o campo isFeatured do evento. */
export const setEventFeatured = async (
  eventId: string | Types.ObjectId,
  isFeatured: boolean
) => {
  return AcademicEventModel.findByIdAndUpdate(eventId, { isFeatured }, { new: true }).exec();
};

/**
 * Eventos em destaque públicos e publicados (paginado). A regra (fixados + em andamento + próximos + encerrados
 * recentes) e a ordem ficam em eventFeaturedRules.helper. O conjunto é limitado pelas janelas de tempo, então
 * ordenamos em memória em vez de um aggregate com prioridade calculada.
 */
export const findFeaturedEventsPaginated = async (page = 1, limit = 10, now: Date = new Date()) => {
  const events = await AcademicEventModel.find(buildFeaturedFilter(now)).lean().exec();
  events.sort(compareFeatured);

  const skip = (page - 1) * limit;
  return {
    events: events.slice(skip, skip + limit),
    total: events.length,
    page,
    limit,
    totalPages: Math.ceil(events.length / limit),
  };
};
