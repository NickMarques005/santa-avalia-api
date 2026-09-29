import { Types } from "mongoose";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { Task } from "@app-types/features/task/task.types";
import { getEventWithMembers } from "@domains/events/helpers/loadEventWithMembers.helper";
import { ProjectModel } from "@domains/projects/models/project.model";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@utils/errors";

/**
 * Rotas de Task são flat (`/tasks/...`, não `/events/:eventId/tasks`) — não há
 * `req.event` vindo de `loadEvent`. Toda checagem de evento/permissão acontece
 * aqui, na camada de service, usando o helper puro `getEventWithMembers`.
 */
export const loadTaskEventContext = async (
  task: Pick<Task, "scope" | "eventId">,
): Promise<AcademicEvent | null> => {
  if (task.scope === "personal" || !task.eventId) return null;
  return getEventWithMembers(task.eventId);
};

/**
 * Leitura: task pessoal só é visível pro dono (404, não 403, pra quem não é —
 * mesmo idioma de assertDisciplineBelongsToEvent). Task de evento/projeto é
 * visível a qualquer membro do evento (visão de equipe).
 */
export const assertTaskViewable = (
  task: Task,
  event: AcademicEvent | null,
  actorUid: string,
  actorObjectId: string | null,
): void => {
  if (task.scope === "personal") {
    if (!actorObjectId || task.createdBy !== actorObjectId) {
      throw new NotFoundError("Tarefa não encontrada.");
    }
    return;
  }
  const isMember = event?.members?.some((m) => m.uid === actorUid);
  if (!isMember) throw new NotFoundError("Tarefa não encontrada.");
};

/**
 * Edição/status/exclusão: dono (pessoal); criador, qualquer assignee atual,
 * ou organizador (evento/projeto) — decisão de negócio confirmada com o
 * usuário (ver RDN de sincronização). `assignees` já vem formatado como
 * ActivityActor[] (id = Mongo ObjectId em string).
 */
export const assertTaskEditable = (
  task: Task,
  event: AcademicEvent | null,
  actorUid: string,
  actorObjectId: string | null,
): void => {
  if (task.scope === "personal") {
    if (!actorObjectId || task.createdBy !== actorObjectId) {
      throw new ForbiddenError("Apenas o dono pode editar esta tarefa.");
    }
    return;
  }

  const isCreator = !!actorObjectId && task.createdBy === actorObjectId;
  const isAssignee = !!actorObjectId && (task.assignees ?? []).some((a) => a.id === actorObjectId);
  const isOrganizer = !!event?.members?.some((m) => m.uid === actorUid && m.isOrganizer);

  if (!isCreator && !isAssignee && !isOrganizer) {
    throw new ForbiddenError("Apenas criador, designado ou organizador pode editar esta tarefa.");
  }
};

/** Criação em evento/projeto: qualquer membro do evento (RDN — tasks são livres). */
export const assertCanCreateInEvent = (event: AcademicEvent | null, actorUid: string): void => {
  if (!event) throw new NotFoundError("Evento não encontrado.");
  if (!event.members?.some((m) => m.uid === actorUid)) {
    throw new ForbiddenError("Acesso restrito a membros do evento.");
  }
};

export const assertEventNotArchivedForTask = (event: AcademicEvent | null): void => {
  if (event?.isArchived) {
    throw new ConflictError("Evento arquivado — desarquive para editar tarefas.");
  }
};

/**
 * Assignees SEMPRE validados contra os membros do EVENTO — mesmo em
 * scope:"project", já que Project.groupMembers são snapshots do time
 * avaliado (nome/email/RA), sem vínculo com contas reais (ver RDN).
 */
export const validateAssigneesAreEventMembers = (event: AcademicEvent, assigneeIds: string[]): void => {
  const memberIdSet = new Set((event.members ?? []).map((m) => m.id));
  const invalid = assigneeIds.filter((id) => !memberIdSet.has(id));
  if (invalid.length) {
    throw new BadRequestError(`Assignees inválidos (não são membros do evento): ${invalid.join(", ")}`);
  }
};

/** scope:"project" — projectId precisa pertencer ao eventId informado. */
export const resolveTaskProjectContext = async (eventId: string, projectId: string): Promise<void> => {
  if (!Types.ObjectId.isValid(projectId)) throw new NotFoundError("Projeto não encontrado neste evento.");
  const project = await ProjectModel.findOne({ _id: projectId, eventId, isDeleted: false })
    .select("_id")
    .lean();
  if (!project) throw new NotFoundError("Projeto não encontrado neste evento.");
};
