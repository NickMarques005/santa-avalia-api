import { Job } from "bullmq";
import { TaskModel } from "@domains/tasks/models/task.model";
import { addNotificationJob } from "../../notifications/notification.job";
import { TaskDueJobData } from "./taskDueReminder.job";

/**
 * Guarded no-op se a task não existe mais, foi excluída, ou já saiu de um
 * status ativo (concluída/cancelada) entre o agendamento e o disparo — mesmo
 * idioma de eventScheduleLifecycleProcessor.
 */
export const taskDueReminderProcessor = async (job: Job) => {
  switch (job.name) {
    case "task-due": {
      const { taskId } = job.data as TaskDueJobData;
      const task = await TaskModel.findOne({ _id: taskId, isDeleted: false })
        .select("title dueDate status scope eventId assignees createdBy")
        .lean();

      if (!task || !task.dueDate || ["done", "cancelled"].includes(task.status)) return;

      const recipients =
        task.scope === "personal"
          ? [task.createdBy]
          : task.assignees?.length
            ? task.assignees
            : [task.createdBy];
      const recipientIds = recipients.filter(Boolean).map((id) => String(id));
      if (recipientIds.length === 0) return;

      const kind: "due_soon" | "overdue" = Date.now() > new Date(task.dueDate).getTime() ? "overdue" : "due_soon";

      await Promise.all(
        recipientIds.map((userId) =>
          addNotificationJob({
            userId,
            title: kind === "overdue" ? "Tarefa atrasada" : "Tarefa com prazo hoje",
            message: `A tarefa "${task.title}" está ${kind === "overdue" ? "atrasada" : "com prazo hoje"}.`,
            type: "task",
            content: {
              taskId: String(task._id),
              taskTitle: task.title,
              eventId: task.eventId ? String(task.eventId) : undefined,
              kind,
            },
          }).catch(() => {}),
        ),
      );
      return;
    }

    default:
      throw new Error(`(taskDueReminderProcessor) job.name desconhecido: ${job.name}`);
  }
};
