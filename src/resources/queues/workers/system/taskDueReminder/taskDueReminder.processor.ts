import { Job } from "bullmq";
import { sendTaskDueReminder } from "@domains/tasks/services/taskReminder.service";
import { TaskDueJobData } from "./taskDueReminder.job";

/**
 * Job delayed `task-due` = "acelerador" de precisão do lembrete de prazo. Toda a lógica (destinatários, tipo
 * due_soon/overdue, guarda de tarefa concluída/cancelada/removida e o claim atômico que impede aviso duplicado)
 * está em `sendTaskDueReminder`, a MESMA função que o varredor do loop de manutenção usa quando o Redis perde o
 * job. Um job velho (prazo adiado depois do agendamento) vira no-op: o claim exige que o prazo já tenha vencido.
 */
export const taskDueReminderProcessor = async (job: Job) => {
  switch (job.name) {
    case "task-due": {
      const { taskId } = job.data as TaskDueJobData;
      await sendTaskDueReminder(taskId);
      return;
    }

    default:
      throw new Error(`(taskDueReminderProcessor) job.name desconhecido: ${job.name}`);
  }
};
