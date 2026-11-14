import { Types } from "mongoose";
import { BadRequestError, ConflictError, HttpError, NotFoundError } from "@utils/errors";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { EventSession } from "@app-types/features/eventSession/eventSession.types";
import { emitResourceSocket } from "@domains/events/helpers/emitResourceSocket.helper";
import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import { EventSessionRepository } from "../repositories/eventSession.repository";
import { ProjectSessionAssignmentRepository } from "../repositories/projectSessionAssignment.repository";
import { EventSessionStatus, PasteEventSessionInput, UpdateEventSessionInput } from "../dtos/eventSession.dto";
import { getEventSessionStatus } from "../helpers/sessionStatus.helper";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { ProjectModel } from "@domains/projects/models/project.model";

/**
 * Com o evento em andamento só vínculo de projeto DESPUBLICADO (rascunho/inscrição tardia) muda de sessão: o de
 * projeto publicado já tem avaliações com a janela da sessão, e mexer nela mudaria o que os avaliadores estão fazendo.
 * Ao publicar, as avaliações nascem com a sessão nova. Antes do início, livre; depois do fim, a rota já barra.
 */
const assertLiveSessionLinkAllowed = async (eventId: string, projectIds: string[]): Promise<void> => {
  const event = await AcademicEventModel.findById(eventId).select("status").lean();
  if (event?.status !== "in_progress" || projectIds.length === 0) return;
  const published = await ProjectModel.exists({ _id: { $in: projectIds }, isPublished: true });
  if (published) {
    throw new ConflictError(
      "O evento já começou — só vínculos de projetos ainda não publicados podem mudar de sessão.",
      "EVENT_STARTED",
    );
  }
};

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
  orphaned?: boolean,
) => {
  if (!Types.ObjectId.isValid(eventId)) throw new BadRequestError("eventId inválido.");
  const result = await EventSessionRepository.findPaged({ eventId, page, limit, search, status, orphaned });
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

/**
 * Remoção segura de sessão desatualizada — compartilhada por DELETE, `paste` (deleteSource) e qualquer fluxo futuro.
 * Só órfãs podem ser removidas (RDN §6: as demais nascem/somem via regeneração de período — apagar uma atual só
 * faria a próxima edição de período recriá-la). Com designações, exige `discardAssignments` explícito: apagar em
 * silêncio deixaria os vínculos sem sessão (e, em evento publicado, sem janela de avaliação).
 * Sem transação Mongo: apaga a sessão primeiro e só então limpa as designações, para que uma designação criada no
 * meio do caminho nunca fique apontando para uma sessão que não existe mais.
 */
const removeOrphanSession = async (
  session: { _id: Types.ObjectId | string; orphaned?: boolean },
  { discardAssignments = false }: { discardAssignments?: boolean } = {},
): Promise<void> => {
  if (!session.orphaned) {
    throw new ConflictError("Só é possível remover sessões órfãs.");
  }

  const assignmentCount = await ProjectSessionAssignmentRepository.countByEventSessionId(session._id);
  if (assignmentCount > 0 && !discardAssignments) {
    throw new ConflictError(
      `Esta sessão ainda tem ${assignmentCount} ${assignmentCount === 1 ? "item designado" : "itens designados"}.`,
      "SESSION_HAS_ASSIGNMENTS",
      { count: assignmentCount },
    );
  }

  await EventSessionRepository.deleteById(String(session._id));
  await ProjectSessionAssignmentRepository.deleteByEventSessionIds([session._id]);
};

export const deleteSessionService = async (
  eventId: string,
  id: string,
  actorUserId?: string | null,
  options: { discardAssignments?: boolean } = {},
): Promise<void> => {
  const session = await getOwnedSession(eventId, id);
  await removeOrphanSession(session, options);

  safeEmit(eventId, "session_updated", id, actorUserId, undefined, "deleteSessionService");
};

export interface PasteSessionResult {
  /** Sessão de destino já com os campos colados. */
  session: EventSession;
  movedAssignmentIds: string[];
  sourceDeleted: boolean;
  /** Designações que ainda estavam na origem quando `deleteSource` foi pedido sem `discardAssignments`. */
  remainingAssignments: number;
}

/**
 * "Cola" campos e designações de uma sessão (origem) em outra (destino) — motor único do copiar/colar e do
 * sincronizar (que é este mesmo fluxo com todos os campos, `assignmentIds: "all"` e `deleteSource`).
 * Designações são MOVIDAS, não copiadas: `formAssignmentId` é único em ProjectSessionAssignment. Campo nulo na
 * origem ("herda do slot") não limpa o do destino. Sem transação Mongo: cada passo é idempotente (um retry
 * reaplica os mesmos campos e não acha designações a mais para mover), e a origem só é removida por último.
 */
export const pasteSessionService = async (
  eventId: string,
  targetId: string,
  input: PasteEventSessionInput,
  actorUserId?: string | null,
): Promise<PasteSessionResult> => {
  const { sourceSessionId, deleteSource, discardAssignments } = input;
  if (sourceSessionId === targetId) {
    throw new BadRequestError("A sessão de origem e a de destino precisam ser diferentes.");
  }

  const target = await getOwnedSession(eventId, targetId);
  const source = await getOwnedSession(eventId, sourceSessionId).catch((err) => {
    // Código próprio: o front limpa o clipboard quando é a ORIGEM que sumiu (e não o destino).
    if (err instanceof NotFoundError) {
      throw new HttpError("A sessão de origem não existe mais.", 404, "SESSION_SOURCE_NOT_FOUND");
    }
    throw err;
  });

  if (target.orphaned) {
    throw new ConflictError("Não é possível colar em uma sessão desatualizada.");
  }
  if (deleteSource && !source.orphaned) {
    throw new ConflictError("Só é possível remover a sessão de origem se ela estiver desatualizada.");
  }

  // 1) Campos — só os escolhidos, só os que a origem tem.
  const updates: Record<string, unknown> = {};
  for (const field of new Set(input.fields)) {
    const value = source[field];
    if (value != null) updates[field] = value;
  }
  let targetDoc = target;
  if (Object.keys(updates).length > 0) {
    const updated = await EventSessionRepository.updateById(targetId, updates);
    if (!updated) throw new NotFoundError("Sessão não encontrada.");
    targetDoc = updated;
  }

  // 2) Designações — o filtro por origem faz ids que já saíram dela (movidos por outro usuário) serem ignorados.
  const wantsAssignments = input.assignmentIds === "all" || input.assignmentIds.length > 0;
  const movedAssignmentIds = wantsAssignments
    ? await ProjectSessionAssignmentRepository.move({
        eventId,
        fromSessionId: sourceSessionId,
        toSessionId: targetId,
        formAssignmentIds: input.assignmentIds === "all" ? undefined : Array.from(new Set(input.assignmentIds)),
      })
    : [];

  // 3) Origem — por último. Se sobraram designações e não há `discardAssignments`, NÃO apaga.
  let sourceDeleted = false;
  let remainingAssignments = 0;
  if (deleteSource) {
    try {
      await removeOrphanSession(source, { discardAssignments });
      sourceDeleted = true;
    } catch (err) {
      if (err instanceof ConflictError && err.code === "SESSION_HAS_ASSIGNMENTS") {
        remainingAssignments = (err.details as { count: number }).count;
      } else {
        throw err;
      }
    }
  }

  const sessionOut = fmt(targetDoc);
  safeEmit(eventId, "session_updated", targetId, actorUserId, sessionOut, "pasteSessionService");
  if (sourceDeleted) {
    safeEmit(eventId, "session_updated", sourceSessionId, actorUserId, undefined, "pasteSessionService");
  }
  if (movedAssignmentIds.length > 0) {
    safeEmit(eventId, "session_assignment_changed", targetId, actorUserId, undefined, "pasteSessionService");
    if (!sourceDeleted) {
      safeEmit(eventId, "session_assignment_changed", sourceSessionId, actorUserId, undefined, "pasteSessionService");
    }
  }

  return { session: sessionOut, movedAssignmentIds, sourceDeleted, remainingAssignments };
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

  await assertLiveSessionLinkAllowed(eventId, assignments.map((a) => String(a!.projectId)));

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
  const assignment = await FormAssignmentRepository.findById(formAssignmentId);
  if (assignment) await assertLiveSessionLinkAllowed(eventId, [String(assignment.projectId)]);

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
  pasteSessionService,
  assignFormAssignmentsService,
  removeAssignmentService,
  getSessionForFormAssignmentService,
  getSessionsForProjectService,
};
