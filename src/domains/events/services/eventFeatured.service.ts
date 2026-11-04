import * as eventCoreRepo from "../repositories/eventCore.repository";
import * as eventFeaturedRepo from "../repositories/eventFeatured.repository";
import * as userRepo from "../../users/repositories/user.repository";
import { Types } from "mongoose";
import { BadRequestError, NotFoundError } from "@utils/errors";
import { mapToFeaturedEventItem } from "../helpers/eventItemMapper.helper";
import { countProjectsByEventIds } from "../../projects/repositories/project.repository";

/**
 * Inverte o estado isFeatured do evento (fixar/desafixar no destaque; o destaque automático independe disto).
 * Apenas admins devem chamar este método (verificado no controller/middleware).
 */
export const toggleEventFeatured = async (eventId: string) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const event = await eventCoreRepo.findEventById(eventId);
  if (!event) throw new NotFoundError("Evento não encontrado.");

  const currentFeatured = (event as any).isFeatured ?? false;
  const updated = await eventFeaturedRepo.setEventFeatured(eventId, !currentFeatured);
  if (!updated)
    throw new NotFoundError("Evento não encontrado para atualizar.");

  return {
    id: String(updated._id),
    isFeatured: (updated as any).isFeatured as boolean,
  };
};

/**
 * Lista paginada de eventos em destaque com contexto do usuário autenticado.
 */
export const getFeaturedEventsPaginated = async (
  userId: string,
  page = 1,
  limit = 10,
) => {
  const user = await userRepo.findUserByUid(userId);
  const userObjectId = user?._id as Types.ObjectId | undefined;

  const result = await eventFeaturedRepo.findFeaturedEventsPaginated(page, limit);
  const projectCounts = await countProjectsByEventIds(result.events.map((doc: any) => doc._id));
  const items = result.events.map((doc) =>
    mapToFeaturedEventItem(doc, userObjectId, projectCounts),
  );

  return { ...result, events: items };
};
