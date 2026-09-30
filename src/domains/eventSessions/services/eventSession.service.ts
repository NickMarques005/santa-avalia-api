import { Types } from "mongoose";
import { BadRequestError, ConflictError, NotFoundError } from "@utils/errors";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { EventSession } from "@app-types/features/eventSession/eventSession.types";
import { emitResourceSocket } from "@domains/events/helpers/emitResourceSocket.helper";
import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import { EventSessionRepository } from "../repositories/eventSession.repository";
import { ProjectSessionAssignmentRepository } from "../repositories/projectSessionAssignment.repository";
import { EventSessionStatus, UpdateEventSessionInput } from "../dtos/eventSession.dto";
import { getEventSessionStatus } from "../helpers/sessionStatus.helper";

const fmt = (doc: unknown): EventSession => {
  const session = formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as Omit<EventSession, "status">;
  return { ...session, status: getEventSessionStatus(session.startsAt, session.endsAt) };
};

const safeEmit = (
  eventId: string,
  subType: "session_updated" | "session_assignment_changed",
  resourceId: string,
  actorUserId: string | null | undefined,
  data: unknown,
  context: string,
) => {
  try {
    emitResourceSocket(eventId, "session", subType, resourceId, actorUserId ?? "system", data);
  } catch (err) {
    console.error(`(${context}) Falha ao emitir socket:`, err);
  }
};

export const listSessionsService = async (
  eventId: string,
  page: number,
  limit: number,
  search?: string,
  status?: EventSessionStatus,
) => {
  if (!Types.ObjectId.isValid(eventId)) throw new BadRequestError("eventId inválido.");
  const result = await EventSessionRepository.findPaged({ eventId, page, limit, search, status });
  return { ...result, items: result.items.map(fmt) };
};

const getOwnedSession = async (eventId: string, id: string) => {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestError("ID inválido.");
  const session = await EventSessionRepository.findById(id);
  if (!session || String(session.eventId) !== eventId) {
    throw new NotFoundError("Sessão não encontrada neste evento.");
  }
  return session;
};

export const getSessionByIdService = async (eventId: string, id: string): Promise<EventSession> => {
  const session = await getOwnedSession(eventId, id);
  return fmt(session);
};

export const updateSessionService = async (
  eventId: string,
  id: string,
  updates: UpdateEventSessionInput,
  actorUserId?: string | null,
): Promise<EventSession> => {
  await getOwnedSession(eventId, id);
  const updated = await EventSessionRepository.updateById(id, updates);
  if (!updated) throw new NotFoundError("Sessão não encontrada.");

  const sessionOut = fmt(updated);
  safeEmit(eventId, "session_updated", id, actorUserId, sessionOut, "updateSessionService");
  return sessionOut;
};

/** Só sessões órfãs podem ser removidas diretamente (RDN §6) — as demais nascem/somem via regeneração de período. */
export const deleteSessionService = async (
  eventId: string,
  id: string,
  actorUserId?: string | null,
): Promise<void> => {
  const session = await getOwnedSession(eventId, id);
  if (!session.orphaned) {
    throw new ConflictError("Só é possível remover sessões órfãs.");
  }

  await ProjectSessionAssignmentRepository.deleteByEventSessionIds([session._id]);
  await EventSessionRepository.deleteById(id);

  safeEmit(eventId, "session_updated", id, actorUserId, undefined, "deleteSessionService");
};

/**
 * Designa em lote — cada `formAssignmentId` é realocado independentemente
 * (upsert atômico por chave única), então o lote pode conter ids que hoje
 * apontam pra sessões diferentes entre si (checklist de backend #8).
 */
export const assignFormAssignmentsService = async (
  eventId: string,
  sessionId: string,
  formAssignmentIds: string[],
  actorUserId?: string | null,
): Promise<EventSession> => {
  const session = await getOwnedSession(eventId, sessionId);

  const dedupedIds = Array.from(new Set(formAssignmentIds));
  const assignments = await Promise.all(dedupedIds.map((id) => FormAssignmentRepository.findById(id)));
  assignments.forEach((assignment, idx) => {
    if (!assignment) throw new NotFoundError(`FormAssignment ${dedupedIds[idx]} não encontrado.`);
    if (String(assignment.eventId) !== eventId) {
      throw new BadRequestError(`FormAssignment ${dedupedIds[idx]} não pertence a este evento.`);
    }
  });

  // Sessões de origem (antes da troca) — precisam de invalidação também.
  const previous = await ProjectSessionAssignmentRepository.findByFormAssignmentIds(dedupedIds);
  const affectedSessionIds = new Set<string>([sessionId, ...previous.map((p) => String(p.eventSessionId))]);

  await Promise.all(dedupedIds.map((id) => ProjectSessionAssignmentRepository.upsert(id, sessionId, eventId)));

  const sessionOut = fmt(session);
  for (const affectedId of affectedSessionIds) {
    safeEmit(
      eventId,
      "session_assignment_changed",
      affectedId,
      actorUserId,
      affectedId === sessionId ? sessionOut : undefined,
      "assignFormAssignmentsService",
    );
  }

  return sessionOut;
};

export const removeAssignmentService = async (
  eventId: string,
  sessionId: string,
  formAssignmentId: string,
  actorUserId?: string | null,
): Promise<void> => {
  await getOwnedSession(eventId, sessionId);
  if (!Types.ObjectId.isValid(formAssignmentId)) throw new BadRequestError("formAssignmentId inválido.");

  const deleted = await ProjectSessionAssignmentRepository.deleteByFormAssignmentAndSession(
    formAssignmentId,
    sessionId,
  );
  if (!deleted) throw new NotFoundError("Designação não encontrada para esta sessão.");

  safeEmit(eventId, "session_assignment_changed", sessionId, actorUserId, undefined, "removeAssignmentService");
};

export const getSessionForFormAssignmentService = async (
  eventId: string,
  formAssignmentId: string,
): Promise<{ eventSessionId: string | null; session: EventSession | null }> => {
  if (!Types.ObjectId.isValid(formAssignmentId)) throw new BadRequestError("formAssignmentId inválido.");

  const assignment = await ProjectSessionAssignmentRepository.findByFormAssignmentId(formAssignmentId);
  if (!assignment || String(assignment.eventId) !== eventId) {
    return { eventSessionId: null, session: null };
  }

  const session = await EventSessionRepository.findById(String(assignment.eventSessionId));
  return {
    eventSessionId: String(assignment.eventSessionId),
    session: session ? fmt(session) : null,
  };
};

export const getSessionsForProjectService = async (eventId: string, projectId: string): Promise<EventSession[]> => {
  if (!Types.ObjectId.isValid(projectId)) throw new BadRequestError("projectId inválido.");

  const formAssignments = await FormAssignmentRepository.findByProject(projectId);
  const formAssignmentIds = formAssignments.map((fa: { _id: unknown }) => String(fa._id));
  if (!formAssignmentIds.length) return [];

  const assignments = await ProjectSessionAssignmentRepository.findByFormAssignmentIds(formAssignmentIds);
  const sessionIds = Array.from(new Set(assignments.map((a) => String(a.eventSessionId))));
  if (!sessionIds.length) return [];

  const sessions = await EventSessionRepository.findByIds(sessionIds);
  return sessions.map(fmt);
};

export const EventSessionService = {
  listSessionsService,
  getSessionByIdService,
  updateSessionService,
  deleteSessionService,
  assignFormAssignmentsService,
  removeAssignmentService,
  getSessionForFormAssignmentService,
  getSessionsForProjectService,
};
