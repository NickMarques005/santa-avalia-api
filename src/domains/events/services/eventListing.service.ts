import * as eventListingRepo from "../repositories/eventListing.repository";
import * as savedEventRepo from "../repositories/savedEvent.repository";
import * as userRepo from "../../users/repositories/user.repository";
import { Types } from "mongoose";
import { resolveUserToObjectId } from "@domains/users/helpers/resolveUserIdentifiers.helper";
import { buildUserIdentifiersFromUserDoc } from "@domains/users/helpers/buildUserIdentifiersFromUserDoc";
import {
  EventQueryOpts,
  MyEventsQueryOpts,
} from "../types/event.query.types";
import { EventStatus } from "@app-types/features/event/event.structure.types";
import { mapToAppEventItem, mapToMyEventItem } from "../helpers/eventItemMapper.helper";

/** Resolve o objectId + role do usuário autenticado pra dar contexto ao mapper
 *  (isEventMember, allowsDirectJoin etc.) — uid ausente = mapeia sem contexto de usuário. */
async function resolveMapperContext(
  uid?: string,
): Promise<{ userObjectId?: Types.ObjectId; userRole?: string }> {
  if (!uid) return {};
  const user = await userRepo.findUserByUid(uid);
  if (!user) return {};
  return { userObjectId: user._id as Types.ObjectId, userRole: (user as any).role };
}

/** Lista paginada de eventos por username (faz lookup do usuário e busca events) */
export const getEventsByUsernamePaginated = async (
  username: string,
  page = 1,
  limit = 10,
  opts?: MyEventsQueryOpts,
) => {
  const empty = {
    events: [],
    total: 0,
    page,
    limit,
    totalPages: 0,
    counts: undefined,
  };
  if (!username || username.trim().length === 0) return empty;
  const user = await userRepo.findUserByUsername(username);
  if (!user) return empty;
  const identifiers = buildUserIdentifiersFromUserDoc(user);
  if (identifiers.length === 0) return empty;

  const { isPublished: _p, status: _s, ...baseOpts } = opts ?? {};

  const [
    result,
    countAll,
    countInProgress,
    countUpcoming,
    countCompleted,
    countDraft,
    countCancelled,
    countArchived,
  ] = await Promise.all([
    eventListingRepo.findEventsByUserIdentifiersPaginated(
      identifiers,
      page,
      limit,
      opts,
    ),
    eventListingRepo.countEventsByUserIdentifiers(identifiers, baseOpts),
    eventListingRepo.countEventsByUserIdentifiers(identifiers, {
      ...baseOpts,
      status: "in_progress" as EventStatus,
    }),
    eventListingRepo.countEventsByUserIdentifiers(identifiers, {
      ...baseOpts,
      status: "upcoming" as EventStatus,
    }),
    eventListingRepo.countEventsByUserIdentifiers(identifiers, {
      ...baseOpts,
      status: "completed" as EventStatus,
    }),
    eventListingRepo.countEventsByUserIdentifiers(identifiers, {
      ...baseOpts,
      isPublished: false,
    }),
    eventListingRepo.countEventsByUserIdentifiers(identifiers, {
      ...baseOpts,
      status: "cancelled" as EventStatus,
    }),
    // sempre "archived", independente da aba/lifecycle selecionada — vira o
    // badge estável da aba "Arquivados" (mesmo raciocínio do count de draft).
    eventListingRepo.countEventsByUserIdentifiers(identifiers, {
      ...baseOpts,
      status: undefined,
      lifecycle: "archived",
    }),
  ]);

  const counts = {
    all: countAll,
    in_progress: countInProgress,
    upcoming: countUpcoming,
    completed: countCompleted,
    draft: countDraft,
    cancelled: countCancelled,
    archived: countArchived,
  };

  return { ...result, counts };
};

/** Lista paginada de eventos do usuário autenticado mapeados para MyEventItemResponse */
export const getUserEventsPaginated = async (
  uid: string,
  page = 1,
  limit = 10,
  opts?: MyEventsQueryOpts,
) => {
  const empty = {
    events: [],
    total: 0,
    page,
    limit,
    totalPages: 0,
    counts: undefined,
  };
  if (!uid?.trim()) return empty;

  const user = await userRepo.findUserByUid(uid);
  if (!user) return empty;

  const userObjectId = user._id as Types.ObjectId;
  const userRole = (user as any).role as string | undefined;

  const { isPublished: _p, status: _s, ...baseOpts } = opts ?? {};

  const [
    result,
    countAll,
    countInProgress,
    countUpcoming,
    countCompleted,
    countDraft,
    countCancelled,
    countArchived,
  ] = await Promise.all([
    eventListingRepo.findEventsByUserIdentifiersPaginated(
      [userObjectId],
      page,
      limit,
      opts,
    ),
    eventListingRepo.countEventsByUserIdentifiers([userObjectId], baseOpts),
    eventListingRepo.countEventsByUserIdentifiers([userObjectId], {
      ...baseOpts,
      status: "in_progress" as EventStatus,
    }),
    eventListingRepo.countEventsByUserIdentifiers([userObjectId], {
      ...baseOpts,
      status: "upcoming" as EventStatus,
    }),
    eventListingRepo.countEventsByUserIdentifiers([userObjectId], {
      ...baseOpts,
      status: "completed" as EventStatus,
    }),
    eventListingRepo.countEventsByUserIdentifiers([userObjectId], {
      ...baseOpts,
      status: "draft" as EventStatus,
    }),
    eventListingRepo.countEventsByUserIdentifiers([userObjectId], {
      ...baseOpts,
      status: "cancelled" as EventStatus,
    }),
    // sempre "archived", independente da aba/lifecycle selecionada — vira o
    // badge estável da aba "Arquivados" (mesmo raciocínio do count de draft).
    eventListingRepo.countEventsByUserIdentifiers([userObjectId], {
      ...baseOpts,
      status: undefined,
      lifecycle: "archived",
    }),
  ]);

  const savedEventIds = await savedEventRepo.findSavedEventIdsForUser(
    userObjectId,
    result.events.map((doc: any) => doc._id),
  );

  const events = result.events.map((doc) =>
    mapToMyEventItem(doc, userObjectId, userRole, savedEventIds),
  );

  const counts = {
    all: countAll,
    in_progress: countInProgress,
    upcoming: countUpcoming,
    completed: countCompleted,
    draft: countDraft,
    cancelled: countCancelled,
    archived: countArchived,
  };

  return { ...result, events, counts };
};

/** Lista paginada de eventos que o usuário NÃO participa */
export const getNotInvolvedEventsPaginated = async (
  userIdOrUsername: string | { uid?: string; _id?: any },
  page = 1,
  limit = 10,
  opts?: EventQueryOpts,
) => {
  const identifiers: Array<Types.ObjectId> = [];

  if (typeof userIdOrUsername === "string") {
    const r = await resolveUserToObjectId(userIdOrUsername);
    if (r) identifiers.push(r);
  } else if (userIdOrUsername && typeof userIdOrUsername === "object") {
    if (
      userIdOrUsername._id &&
      Types.ObjectId.isValid(String(userIdOrUsername._id))
    ) {
      identifiers.push(new Types.ObjectId(String(userIdOrUsername._id)));
    } else if (userIdOrUsername._id) {
      const maybe = await resolveUserToObjectId(String(userIdOrUsername._id));
      if (maybe) identifiers.push(maybe);
    }
    if (userIdOrUsername.uid) {
      const r = await resolveUserToObjectId(String(userIdOrUsername.uid));
      if (r) identifiers.push(r);
    }
  }

  const userObjectId = identifiers[0];
  const userRole = userObjectId
    ? ((await userRepo.findUserById(String(userObjectId))) as any)?.role
    : undefined;

  if (identifiers.length === 0) {
    const result = await eventListingRepo.findAllEventsPaginated(page, limit, {
      ...(opts ?? {}),
      onlyPublished: true,
    });
    return {
      ...result,
      events: result.events.map((doc) => mapToAppEventItem(doc)),
    };
  }

  const result = await eventListingRepo.findEventsNotInvolvingUserPaginated(
    identifiers,
    page,
    limit,
    { ...(opts ?? {}), onlyPublished: true },
  );
  return {
    ...result,
    events: result.events.map((doc) => mapToAppEventItem(doc, userObjectId, userRole)),
  };
};

/** Lista paginada de eventos pendentes (upcoming) */
export const getPendingEventsPaginated = async (
  page = 1,
  limit = 10,
  opts?: EventQueryOpts,
  uid?: string,
) => {
  const { userObjectId, userRole } = await resolveMapperContext(uid);
  const result = await eventListingRepo.findPendingEventsPaginated(page, limit, opts);
  return {
    ...result,
    events: result.events.map((doc) => mapToAppEventItem(doc, userObjectId, userRole)),
  };
};

/** Lista paginada de todos os eventos */
export const getAllEventsPaginated = async (
  page = 1,
  limit = 10,
  opts?: EventQueryOpts,
  uid?: string,
) => {
  const { userObjectId, userRole } = await resolveMapperContext(uid);
  const result = await eventListingRepo.findAllEventsPaginated(page, limit, opts);
  return {
    ...result,
    events: result.events.map((doc) => mapToAppEventItem(doc, userObjectId, userRole)),
  };
};

/** Eventos recentes nos quais o usuário autenticado participa (máximo 20). */
export const getUserRecentEvents = async (uid: string, limit = 20) => {
  const clampedLimit = Math.min(Math.max(1, limit), 20);
  const user = await userRepo.findUserByUid(uid);
  if (!user) return [];
  return eventListingRepo.findRecentEventsByUserIdentifiers([user._id], clampedLimit);
};
