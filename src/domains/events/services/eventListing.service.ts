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
import { mapToLiveEventCompactItem } from "../helpers/liveEventItemMapper.helper";
import { countProjectsByEventIds } from "../../projects/repositories/project.repository";
import { countEvaluationProgressByEventIds } from "../../evaluations/repositories/evaluations.repository";
import { eventPresence } from "@resources/socket/presence/eventPresence";
import * as invitationRepo from "@domains/event-invitations/repositories/eventInvitation.repository";
import { BadRequestError, NotFoundError } from "@utils/errors";
import {
  buildAddableEventsFilter,
  toAddableEventItem,
} from "../helpers/eventAddable.helper";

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

/** `projectIds` do evento não é populado: o total vem de uma contagem em lote por `eventId`. */
async function mapAppEvents(docs: any[], userObjectId?: Types.ObjectId, userRole?: string) {
  const projectCounts = await countProjectsByEventIds(docs.map((doc) => doc._id));
  return docs.map((doc) => mapToAppEventItem(doc, userObjectId, userRole, undefined, projectCounts));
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
    countClosed,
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
      status: "closed" as EventStatus,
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
    closed: countClosed,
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

  const { isPublished: _p, status: _s, canEdit, ...baseOpts } = opts ?? {};
  // `canEdit` só recorta a página; os counts das abas continuam os do usuário inteiro.
  const listOpts: MyEventsQueryOpts | undefined = canEdit
    ? { ...opts, editableBy: { userId: userObjectId, role: userRole } }
    : opts;

  const [
    result,
    countAll,
    countInProgress,
    countUpcoming,
    countClosed,
    countCompleted,
    countDraft,
    countCancelled,
    countArchived,
  ] = await Promise.all([
    eventListingRepo.findEventsByUserIdentifiersPaginated(
      [userObjectId],
      page,
      limit,
      listOpts,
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
      status: "closed" as EventStatus,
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

  const eventIds = result.events.map((doc: any) => doc._id);
  const [savedEventIds, projectCounts, evaluationProgress] = await Promise.all([
    savedEventRepo.findSavedEventIdsForUser(userObjectId, eventIds),
    countProjectsByEventIds(eventIds),
    countEvaluationProgressByEventIds(eventIds),
  ]);

  const events = result.events.map((doc) =>
    mapToMyEventItem(doc, userObjectId, userRole, savedEventIds, projectCounts, evaluationProgress),
  );

  const counts = {
    all: countAll,
    in_progress: countInProgress,
    upcoming: countUpcoming,
    closed: countClosed,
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
      events: await mapAppEvents(result.events),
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
    events: await mapAppEvents(result.events, userObjectId, userRole),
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
    events: await mapAppEvents(result.events, userObjectId, userRole),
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
    events: await mapAppEvents(result.events, userObjectId, userRole),
  };
};

/** Eventos recentes do usuário autenticado (ver `findRecentEventsByUserIdentifiers`; máximo 20). */
export const getUserRecentEvents = async (uid: string, limit = 10) => {
  const clampedLimit = Math.min(Math.max(1, limit), 20);
  const user = await userRepo.findUserByUid(uid);
  if (!user) return [];
  return eventListingRepo.findRecentEventsByUserIdentifiers([user._id], clampedLimit);
};

/** Eventos em andamento (ao vivo) dos quais o usuário autenticado é membro — alimenta o widget global. */
export const getUserLiveEvents = async (uid: string, limit = 20) => {
  const user = await userRepo.findUserByUid(uid);
  if (!user) return [];
  const docs = await eventListingRepo.findLiveEventsByUserId(user._id as Types.ObjectId, limit);

  return Promise.all(
    docs.map(async (doc) => {
      // Presença é Redis: se falhar, o card só perde o "N ativos agora" — nunca a lista inteira.
      const online = await eventPresence
        .getPresenceSnapshot(String(doc._id))
        .then((snapshot) => snapshot.onlineCount)
        .catch(() => undefined);
      return mapToLiveEventCompactItem(doc, online);
    }),
  );
};

/**
 * Eventos em que o usuário autenticado pode adicionar/convidar `targetUserId` (organizador ou canManageMembers).
 * Eventos onde o alvo já é membro ou tem convite/solicitação pendente voltam com `blockedReason`, não omitidos.
 */
export const getAddableEventsForUser = async (
  uid: string,
  targetUserId: string,
  page = 1,
  limit = 10,
  search?: string,
) => {
  if (!Types.ObjectId.isValid(targetUserId)) throw new BadRequestError("ID de usuário inválido.");

  const viewer = await userRepo.findUserByUid(uid);
  if (!viewer) throw new NotFoundError("Usuário não encontrado.");
  if (String(viewer._id) === targetUserId) {
    throw new BadRequestError("Você não pode se adicionar a um evento por aqui.");
  }

  const target = await userRepo.findUserById(targetUserId);
  if (!target) throw new NotFoundError("Usuário alvo não encontrado.");
  if ((target as any).status !== "active") {
    throw new BadRequestError("Apenas usuários ativos podem ser adicionados a eventos.");
  }

  const filter = buildAddableEventsFilter(viewer._id as Types.ObjectId, (viewer as any).role, search);
  const result = await eventListingRepo.findAddableEventsPaginated(filter, page, limit);

  const pending = await invitationRepo.findPendingEntriesForUserInEvents(
    result.events.map((doc: any) => doc._id),
    target._id as Types.ObjectId,
  );
  const pendingByEventId = new Map(
    pending.map((row: any) => [
      String(row.eventId),
      row.type === "entry_invite" ? ("pending_invite" as const) : ("pending_request" as const),
    ]),
  );

  return {
    ...result,
    events: result.events.map((doc) => toAddableEventItem(doc, targetUserId, pendingByEventId)),
  };
};
