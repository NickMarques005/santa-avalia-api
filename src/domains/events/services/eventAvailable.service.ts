import * as eventAvailableRepo from "../repositories/eventAvailable.repository";
import * as savedEventRepo from "../repositories/savedEvent.repository";
import * as userRepo from "../../users/repositories/user.repository";
import { Types } from "mongoose";
import { AvailableEventsQueryOpts } from "../types/event.query.types";
import { mapToAppEventItem } from "../helpers/eventItemMapper.helper";
import { countProjectsByEventIds } from "../../projects/repositories/project.repository";

/**
 * Highlights globais de eventos disponíveis para o header da página.
 * Independente dos filtros de listagem — reflete o estado atual do sistema.
 */
export const getAvailableEventsHighlights = async (userId: string) => {
  const user = await userRepo.findUserByUid(userId);
  const userObjectId = user?._id as Types.ObjectId | undefined;
  return eventAvailableRepo.findAvailableEventsHighlights(userObjectId);
};

/**
 * Lista paginada de todos os eventos públicos do app com contexto do usuário autenticado.
 * Suporta busca por nome, filtros de status/isPublished e ordenação.
 * Retorna counts por categoria (all/published/draft) aplicando os filtros ativos sem isPublished.
 */
export const getAvailableEventsPaginated = async (
  userId: string,
  page = 1,
  limit = 20,
  opts?: AvailableEventsQueryOpts,
) => {
  const user = await userRepo.findUserByUid(userId);
  const userObjectId = user?._id as Types.ObjectId | undefined;
  const userRole = user ? (user as any).role : undefined;

  // baseOpts: mesmos filtros ativos mas sem isPublished — base para calcular counts por categoria
  const { isPublished: _omit, ...baseOpts } = opts ?? {};

  const [result, countAll, countPublished, countDraft] = await Promise.all([
    eventAvailableRepo.findAvailableEventsPaginated(page, limit, opts, userObjectId),
    eventAvailableRepo.countAvailableEvents(baseOpts, userObjectId),
    eventAvailableRepo.countAvailableEvents(
      { ...baseOpts, isPublished: true },
      userObjectId,
    ),
    eventAvailableRepo.countAvailableEvents(
      { ...baseOpts, isPublished: false },
      userObjectId,
    ),
  ]);

  const eventIds = result.events.map((doc: any) => doc._id);
  const [savedEventIds, projectCounts] = await Promise.all([
    savedEventRepo.findSavedEventIdsForUser(userObjectId, eventIds),
    countProjectsByEventIds(eventIds),
  ]);

  const items = result.events.map((doc) =>
    mapToAppEventItem(doc, userObjectId, userRole, savedEventIds, projectCounts),
  );

  return {
    ...result,
    events: items,
    counts: { all: countAll, published: countPublished, draft: countDraft },
  };
};
