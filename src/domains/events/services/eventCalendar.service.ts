import * as eventCalendarRepo from "../repositories/eventCalendar.repository";
import * as userRepo from "../../users/repositories/user.repository";
import { Types } from "mongoose";
import { mapToCalendarEventItem, mapToMyEventItem } from "../helpers/eventItemMapper.helper";
import { countProjectsByEventIds } from "../../projects/repositories/project.repository";

/**
 * Eventos do usuário com startDate dentro de um range (sem paginação).
 * dateFrom/dateTo esperados como "YYYY-MM-DD".
 * Retorna também counts (all/published/draft) para o range, independente do filtro isPublished ativo.
 */
export const getUserEventsCalendar = async (
  uid: string,
  dateFrom: string,
  dateTo: string,
  isPublished?: boolean,
) => {
  const empty = {
    data: [],
    meta: { counts: { all: 0, published: 0, draft: 0 } },
  };
  const user = await userRepo.findUserByUid(uid);
  if (!user) return empty;

  const userObjectId = user._id as Types.ObjectId;

  const [docs, countAll, countPublished, countDraft] = await Promise.all([
    eventCalendarRepo.findUserEventsByDateRange(
      [userObjectId],
      dateFrom,
      dateTo,
      isPublished,
    ),
    eventCalendarRepo.countUserEventsByDateRange([userObjectId], dateFrom, dateTo),
    eventCalendarRepo.countUserEventsByDateRange(
      [userObjectId],
      dateFrom,
      dateTo,
      true,
    ),
    eventCalendarRepo.countUserEventsByDateRange(
      [userObjectId],
      dateFrom,
      dateTo,
      false,
    ),
  ]);

  const data = docs.map((doc) => mapToCalendarEventItem(doc, userObjectId));

  return {
    data,
    meta: {
      counts: { all: countAll, published: countPublished, draft: countDraft },
    },
  };
};

/**
 * Eventos do usuário sem startDate definido.
 * Retorna data + meta com total e draftCount.
 */
export const getUserEventsAwaitingDate = async (uid: string) => {
  const user = await userRepo.findUserByUid(uid);
  if (!user) return { data: [], meta: { total: 0, draftCount: 0 } };

  const userObjectId = user._id as Types.ObjectId;
  const userRole = (user as any).role as string | undefined;

  const { events, draftCount } = await eventCalendarRepo.findUserEventsAwaitingDate([
    userObjectId,
  ]);

  const projectCounts = await countProjectsByEventIds(events.map((doc: any) => doc._id));
  const data = events.map((doc) =>
    mapToMyEventItem(doc, userObjectId, userRole, undefined, projectCounts),
  );
  return { data, meta: { total: events.length, draftCount } };
};
