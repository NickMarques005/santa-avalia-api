import { Types } from "mongoose";
import { ITask } from "@domains/tasks/models/task.model.types";
import { ActivityActor, EventActivityKind } from "@app-types/features/activity/activity.types";
import { EventResourceSubType } from "@app-types/features/event/event.socket.types";
import { Task, TaskStatus } from "@app-types/features/task/task.types";
import { CreateTaskInput, UpdateTaskInput } from "../dtos/task.dto";
import { TaskRepository } from "../repositories/task.repository";
import {
  assertCanCreateInEvent,
  assertEventNotArchivedForTask,
  assertTaskEditable,
  assertTaskViewable,
  loadTaskEventContext,
  resolveTaskProjectContext,
  validateAssigneesAreEventMembers,
} from "../helpers/assertTaskPermissions.helper";
import { toNotificationAppUser } from "../helpers/toNotificationAppUser.helper";
import * as userRepo from "@domains/users/repositories/user.repository";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { emitResourceSocket } from "@domains/events/helpers/emitResourceSocket.helper";
import { getEventWithMembers } from "@domains/events/helpers/loadEventWithMembers.helper";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { addNotificationJob } from "@resources/queues/workers/notifications/notification.job";
import {
  cancelTaskDueJob,
  scheduleTaskDueJob,
} from "@resources/queues/workers/system/taskDueReminder/taskDueReminder.job";
import { createEntityFormatter } from "@utils/helpers/format/entityFormatter.helper";
import { ForbiddenError, NotFoundError } from "@utils/errors";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";

/**
 * Populate (assignees/assignedBy/confirmedBy) chega como {id,name,username,avatar}
 * depois de formatEntityId (populate substitui o ObjectId pelo doc completo,
 * que formatEntityId converte _id→id) — só falta mapear avatar→avatarUrl pra
 * bater com o shape ActivityActor.
 */
const mapActor = (a: unknown): ActivityActor | undefined => {
  if (!a || typeof a !== "object") return undefined;
  const obj = a as { id?: string; name?: string; username?: string; avatar?: string | null };
  if (!obj.id || !obj.name) return undefined;
  return { id: obj.id, name: obj.name, username: obj.username ?? undefined, avatarUrl: obj.avatar ?? null };
};

const withTaskActors = (task: Task): Task => ({
  ...task,
  assignees: Array.isArray(task.assignees)
    ? ((task.assignees as unknown[]).map(mapActor).filter((a): a is ActivityActor => !!a) as ActivityActor[])
    : task.assignees,
  assignedBy: mapActor(task.assignedBy),
  confirmedBy: mapActor(task.confirmedBy),
});

export const fmt = createEntityFormatter<Task>(withTaskActors);

const resolveActorObjectId = async (actorUid: string): Promise<string | null> => {
  const oid = await resolveUserObjectId(actorUid);
  return oid ? String(oid) : null;
};

/**
 * EventActivity + socket kind:"resource" (resourceType:"task") — fire-and-forget,
 * mesmo padrão de notifyDisciplineChange. Pula completamente para scope:"personal"
 * (não há room de evento pra transmitir).
 */
const notifyTaskChange = async (
  task: Task,
  actorUid: string | null | undefined,
  subType: EventResourceSubType,
  kind: EventActivityKind,
  message: string,
) => {
  if (task.scope === "personal" || !task.eventId) return;
  try {
    const actingUser = actorUid ? await userRepo.findUserByUid(actorUid) : null;
    const actor = actingUser ? buildActivityActor(actingUser) : undefined;

    await recordEventActivity({
      eventId: task.eventId,
      kind,
      scope: "task",
      message,
      entity: { type: "task", label: task.title },
      actor,
      resources: { taskId: task.id },
    });

    emitResourceSocket(
      task.eventId,
      "task",
      subType,
      task.id,
      actor?.id ?? actorUid ?? "system",
      subType === "task_deleted" ? undefined : task,
    );
  } catch (err) {
    console.error("(notifyTaskChange) Falha ao registrar activity/emitir socket:", err);
  }
};

const notifyNewAssignees = async (task: Task, newAssigneeIds: string[], actorUid: string | null | undefined) => {
  if (task.scope === "personal" || newAssigneeIds.length === 0) return;
  const actingUser = actorUid ? await userRepo.findUserByUid(actorUid) : null;
  const assignedByAppUser = actingUser ? toNotificationAppUser(buildActivityActor(actingUser)) : undefined;

  await Promise.all(
    newAssigneeIds.map((assigneeId) =>
      addNotificationJob({
        userId: assigneeId,
        title: "Você foi designado(a) para uma tarefa",
        message: `Você foi adicionado(a) à tarefa ${bold(task.title)}.`,
        type: "task",
        content: {
          taskId: task.id,
          taskTitle: task.title,
          eventId: task.eventId,
          kind: "assigned",
          assignedBy: assignedByAppUser,
        },
      }).catch(() => {}),
    ),
  );
};

const rescheduleDueReminder = async (task: Task) => {
  await cancelTaskDueJob(task.id);
  if (task.dueDate && !["done", "cancelled"].includes(task.status)) {
    await scheduleTaskDueJob(task.id, new Date(task.dueDate));
  }
};

export type CreateTaskOpts = CreateTaskInput & { createdBy: string };

export const createTaskService = async (opts: CreateTaskOpts): Promise<Task> => {
  const { scope, eventId, projectId, assignees = [], createdBy, ...rest } = opts;

  let event = null;
  if (scope !== "personal") {
    event = await getEventWithMembers(eventId!);
    assertCanCreateInEvent(event, createdBy);
    assertEventNotArchivedForTask(event);
    if (scope === "project") {
      await resolveTaskProjectContext(eventId!, projectId!);
    }
    if (assignees.length > 0) {
      validateAssigneesAreEventMembers(event!, assignees);
    }
  }

  const createdByOid = await resolveUserObjectId(createdBy);

  const payload: Partial<ITask> & { createdBy?: Types.ObjectId | null } = {
    ...rest,
    scope,
    eventId: scope !== "personal" ? new Types.ObjectId(eventId!) : null,
    projectId: scope === "project" ? new Types.ObjectId(projectId!) : null,
    assignees: assignees.map((id) => new Types.ObjectId(id)),
    assignedBy: scope !== "personal" && assignees.length > 0 ? createdByOid : null,
    dueDate: rest.dueDate ? new Date(rest.dueDate) : null,
    status: "todo",
    createdBy: createdByOid,
  };

  const created = await TaskRepository.create(payload);
  const populated = await TaskRepository.findByIdLean(String(created._id));
  const taskOut = fmt<Task>(populated);

  notifyTaskChange(taskOut, createdBy, "task_created", "task-created", `Tarefa ${bold(taskOut.title)} foi criada.`);
  if (assignees.length > 0) {
    notifyNewAssignees(taskOut, assignees, createdBy);
  }
  if (taskOut.dueDate) {
    scheduleTaskDueJob(taskOut.id, new Date(taskOut.dueDate)).catch((err) =>
      console.error("(createTaskService) Falha ao agendar lembrete de prazo:", err),
    );
  }

  return taskOut;
};

export const getTaskByIdService = async (id: string, actorUid: string): Promise<Task> => {
  const doc = await TaskRepository.findByIdLean(id);
  if (!doc) throw new NotFoundError("Tarefa não encontrada.");
  const task = fmt<Task>(doc);

  const actorObjectId = await resolveActorObjectId(actorUid);
  const event = await loadTaskEventContext(task);
  assertTaskViewable(task, event, actorUid, actorObjectId);

  return task;
};

export const updateTaskService = async (id: string, updates: UpdateTaskInput, actorUid: string): Promise<Task> => {
  const doc = await TaskRepository.findByIdLean(id);
  if (!doc) throw new NotFoundError("Tarefa não encontrada.");
  const current = fmt<Task>(doc);

  const actorObjectId = await resolveActorObjectId(actorUid);
  const event = await loadTaskEventContext(current);
  assertTaskEditable(current, event, actorUid, actorObjectId);
  assertEventNotArchivedForTask(event);

  const { assignees, dueDate, ...rest } = updates;
  const setUpdates: Record<string, unknown> = { ...rest };

  let addedAssigneeIds: string[] = [];
  if (assignees !== undefined) {
    if (current.scope === "personal") {
      throw new ForbiddenError("Tarefa pessoal não pode ter assignees.");
    }
    if (!event) throw new NotFoundError("Evento não encontrado.");
    validateAssigneesAreEventMembers(event, assignees);
    const currentAssigneeIds = new Set((current.assignees ?? []).map((a) => a.id));
    addedAssigneeIds = assignees.filter((aid) => !currentAssigneeIds.has(aid));
    setUpdates.assignees = assignees.map((aid) => new Types.ObjectId(aid));
    const assigneesChanged = addedAssigneeIds.length > 0 || assignees.length !== (current.assignees?.length ?? 0);
    if (assigneesChanged) {
      setUpdates.assignedBy = actorObjectId ? new Types.ObjectId(actorObjectId) : null;
    }
  }

  let dueDateChanged = false;
  if (dueDate !== undefined) {
    dueDateChanged = true;
    const nextDueDate = dueDate ? new Date(dueDate) : null;
    setUpdates.dueDate = nextDueDate;
    // Prazo REALMENTE novo = lembrete novo (o claim do varredor/job só passa com dueReminderSentAt nulo); salvar a
    // tarefa com a mesma data não rearma o aviso.
    const currentDueMs = current.dueDate ? new Date(current.dueDate).getTime() : null;
    if ((nextDueDate?.getTime() ?? null) !== currentDueMs) setUpdates.dueReminderSentAt = null;
  }

  const updated = await TaskRepository.updateById(id, setUpdates);
  if (!updated) throw new NotFoundError("Tarefa não encontrada.");
  const taskOut = fmt<Task>(updated);

  notifyTaskChange(taskOut, actorUid, "task_updated", "task-updated", `Tarefa ${bold(taskOut.title)} foi atualizada.`);
  if (addedAssigneeIds.length > 0) {
    notifyNewAssignees(taskOut, addedAssigneeIds, actorUid);
  }
  if (dueDateChanged) {
    rescheduleDueReminder(taskOut).catch((err) =>
      console.error("(updateTaskService) Falha ao reagendar lembrete de prazo:", err),
    );
  }

  return taskOut;
};

const STATUS_MESSAGE_VERB: Record<TaskStatus, string> = {
  todo: "reaberta",
  in_progress: "colocada em andamento",
  blocked: "bloqueada",
  done: "concluída",
  cancelled: "cancelada",
};

export const updateTaskStatusService = async (id: string, status: TaskStatus, actorUid: string): Promise<Task> => {
  const doc = await TaskRepository.findByIdLean(id);
  if (!doc) throw new NotFoundError("Tarefa não encontrada.");
  const current = fmt<Task>(doc);

  const actorObjectId = await resolveActorObjectId(actorUid);
  const event = await loadTaskEventContext(current);
  assertTaskEditable(current, event, actorUid, actorObjectId);
  assertEventNotArchivedForTask(event);

  const updated = await TaskRepository.updateById(id, {
    status,
    confirmedBy: actorObjectId ? new Types.ObjectId(actorObjectId) : null,
  });
  if (!updated) throw new NotFoundError("Tarefa não encontrada.");
  const taskOut = fmt<Task>(updated);

  const kind: EventActivityKind = status === "done" ? "task-completed" : status === "blocked" ? "task-blocked" : "task-updated";
  notifyTaskChange(
    taskOut,
    actorUid,
    "task_status_changed",
    kind,
    `Tarefa ${bold(taskOut.title)} foi ${STATUS_MESSAGE_VERB[status]}.`,
  );

  rescheduleDueReminder(taskOut).catch((err) =>
    console.error("(updateTaskStatusService) Falha ao reagendar lembrete de prazo:", err),
  );

  return taskOut;
};

export const updateTaskChecklistItemService = async (
  id: string,
  itemId: string,
  done: boolean,
  actorUid: string,
): Promise<Task> => {
  const doc = await TaskRepository.findByIdLean(id);
  if (!doc) throw new NotFoundError("Tarefa não encontrada.");
  const current = fmt<Task>(doc);

  const item = (current.checklist ?? []).find((i) => i.id === itemId);
  if (!item) throw new NotFoundError("Item do checklist não encontrado.");

  const actorObjectId = await resolveActorObjectId(actorUid);
  const event = await loadTaskEventContext(current);
  assertTaskEditable(current, event, actorUid, actorObjectId);
  assertEventNotArchivedForTask(event);

  const updated = await TaskRepository.updateChecklistItemById(id, itemId, done);
  if (!updated) throw new NotFoundError("Tarefa não encontrada.");
  const taskOut = fmt<Task>(updated);

  notifyTaskChange(
    taskOut,
    actorUid,
    "task_updated",
    "task-updated",
    `Item ${bold(item.label)} do checklist da tarefa ${bold(taskOut.title)} foi ${done ? "concluído" : "reaberto"}.`,
  );

  return taskOut;
};

export const deleteTaskService = async (id: string, actorUid: string): Promise<Task> => {
  const doc = await TaskRepository.findByIdLean(id);
  if (!doc) throw new NotFoundError("Tarefa não encontrada.");
  const current = fmt<Task>(doc);

  const actorObjectId = await resolveActorObjectId(actorUid);
  const event = await loadTaskEventContext(current);
  assertTaskEditable(current, event, actorUid, actorObjectId);

  const deletedByOid = await resolveUserObjectId(actorUid);
  const deleted = await TaskRepository.softDeleteById(id, deletedByOid);
  if (!deleted) throw new NotFoundError("Tarefa não encontrada.");
  const taskOut = fmt<Task>(deleted);

  cancelTaskDueJob(id).catch((err) => console.error("(deleteTaskService) Falha ao cancelar lembrete de prazo:", err));
  notifyTaskChange(taskOut, actorUid, "task_deleted", "task-deleted", `Tarefa ${bold(taskOut.title)} foi removida.`);

  return taskOut;
};

export const TaskService = {
  createTaskService,
  getTaskByIdService,
  updateTaskService,
  updateTaskStatusService,
  updateTaskChecklistItemService,
  deleteTaskService,
};
