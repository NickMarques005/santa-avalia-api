// Consultas usadas por taskReminder.service (extraídas do service: só acesso a dados, sem regra).
import { TaskModel } from "../models/task.model";
import type { ReminderTask } from "../services/taskReminder.service";

export const updateTaskForClaimTaskReminder = (taskId: string, CLOSED_STATUSES: string[], now: Date, DUE_TOLERANCE_MS: number) =>
    TaskModel.findOneAndUpdate(
        {
          _id: taskId,
          isDeleted: false,
          status: { $nin: CLOSED_STATUSES },
          dueDate: { $ne: null, $lte: new Date(now.getTime() + DUE_TOLERANCE_MS) },
          dueReminderSentAt: null,
        },
        { $set: { dueReminderSentAt: now } },
        { new: true },
      )
        .select("title dueDate scope eventId assignees createdBy")
        .lean<ReminderTask>()
        .exec();

export const updateTaskForSendTaskDueReminder = (taskId: string, now: Date) =>
    TaskModel.updateOne({ _id: taskId, dueReminderSentAt: now }, { $set: { dueReminderSentAt: null } }).exec();

export const findTasksForReconcileTaskReminders = (CLOSED_STATUSES: string[], now: Date, TASK_REMINDER_SWEEP_WINDOW_MS: number, SWEEP_LIMIT: number) =>
    TaskModel.find({
        isDeleted: false,
        status: { $nin: CLOSED_STATUSES },
        dueDate: { $lte: now, $gte: new Date(now.getTime() - TASK_REMINDER_SWEEP_WINDOW_MS) },
        dueReminderSentAt: null,
      })
        .select("_id")
        .limit(SWEEP_LIMIT)
        .lean()
        .exec();
