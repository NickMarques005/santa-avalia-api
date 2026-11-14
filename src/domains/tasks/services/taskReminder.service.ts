import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { TaskModel } from "../models/task.model";
import { addNotificationJob } from "@resources/queues/workers/notifications/notification.job";

/**
 * Lembrete de prazo de tarefa — o Mongo é a fonte da verdade (`dueReminderSentAt`), o BullMQ é só o "acelerador".
 *
 * Antes, o lembrete só existia como um job delayed no Redis (`task-due`): se o Redis zerasse, o lembrete sumia e
 * nada o recriava. Agora o job e o varredor do loop de manutenção (`reconcileTaskReminders`) chamam a MESMA função
 * (`sendTaskDueReminder`), que reivindica o lembrete de forma atômica no Mongo — só quem vence notifica, então o
 * job preciso, o varredor e até duas instâncias da API nunca duplicam o aviso.
 */

/** O varredor só olha prazos vencidos nas últimas 12 h: tarefa antiga (ou anterior a este campo) não gera enxurrada de avisos. */
export const TASK_REMINDER_SWEEP_WINDOW_MS = 12 * 60 * 60 * 1000;
const SWEEP_LIMIT = 200;
/** Folga de relógio: um job que dispara milissegundos antes do prazo não pode virar no-op. */
const DUE_TOLERANCE_MS = 2_000;
const CLOSED_STATUSES = ["done", "cancelled"];

type ReminderTask = {
  _id: unknown;
  title: string;
  dueDate: Date;
  scope: string;
  eventId?: unknown;
  assignees?: unknown[];
  createdBy?: unknown;
};

/**
 * Reivindica o lembrete: só passa se a tarefa existe, está ativa, o prazo JÁ venceu (um job velho cujo prazo foi
 * adiado não dispara cedo nem "queima" o lembrete do prazo novo) e nada foi enviado ainda. Devolve a tarefa ou null.
 */
const claimTaskReminder = (taskId: string, now: Date) =>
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

/**
 * Notifica o(s) responsável(is) pelo prazo da tarefa, uma única vez. Retorna `true` se ESTA chamada enviou.
 * Se nenhum aviso puder ser enfileirado (Redis fora), devolve o claim para o varredor tentar de novo no próximo tick.
 */
export const sendTaskDueReminder = async (taskId: string, now: Date = new Date()): Promise<boolean> => {
  const task = await claimTaskReminder(taskId, now);
  if (!task) return false;

  const recipients =
    task.scope === "personal" ? [task.createdBy] : task.assignees?.length ? task.assignees : [task.createdBy];
  const recipientIds = Array.from(new Set(recipients.filter(Boolean).map((id) => String(id))));
  if (recipientIds.length === 0) return true; // nada a fazer, mas o claim fica (não há quem avisar)

  const kind: "due_soon" | "overdue" = now.getTime() > new Date(task.dueDate).getTime() ? "overdue" : "due_soon";
  const dueMs = new Date(task.dueDate).getTime();

  const results = await Promise.allSettled(
    recipientIds.map((userId) =>
      addNotificationJob({
        userId,
        title: kind === "overdue" ? "Tarefa atrasada" : "Tarefa com prazo hoje",
        message: `A tarefa ${bold(task.title)} está ${kind === "overdue" ? "atrasada" : "com prazo hoje"}.`,
        type: "task",
        // Mesma chave para o job preciso e para o varredor: o BullMQ também ignora o segundo, por precaução.
        dedupeKey: `task-due:${String(task._id)}:${dueMs}`,
        content: {
          taskId: String(task._id),
          taskTitle: task.title,
          eventId: task.eventId ? String(task.eventId) : undefined,
          kind,
        },
      }),
    ),
  );

  if (results.every((result) => result.status === "rejected")) {
    // Nenhum aviso entrou na fila: libera o claim (só se ainda for o nosso) e o varredor tenta de novo.
    await TaskModel.updateOne({ _id: taskId, dueReminderSentAt: now }, { $set: { dueReminderSentAt: null } }).exec();
    console.error(`(taskReminder) Não foi possível enfileirar o lembrete da tarefa ${taskId}; será tentado de novo.`);
    return false;
  }
  return true;
};

export interface TaskReminderSweepReport {
  candidates: number;
  sent: number;
}

/** Passada do loop de manutenção: envia os lembretes vencidos que ficaram sem aviso (Redis perdeu o job, API fora…). */
export const reconcileTaskReminders = async (now: Date = new Date()): Promise<TaskReminderSweepReport> => {
  const candidates = await TaskModel.find({
    isDeleted: false,
    status: { $nin: CLOSED_STATUSES },
    dueDate: { $lte: now, $gte: new Date(now.getTime() - TASK_REMINDER_SWEEP_WINDOW_MS) },
    dueReminderSentAt: null,
  })
    .select("_id")
    .limit(SWEEP_LIMIT)
    .lean()
    .exec();

  let sent = 0;
  for (const candidate of candidates) {
    try {
      if (await sendTaskDueReminder(String(candidate._id), now)) sent++;
    } catch (err) {
      console.error(`❌ (taskReminder) Falha ao enviar o lembrete da tarefa ${String(candidate._id)}:`, err);
    }
  }
  return { candidates: candidates.length, sent };
};

/** Passada do loop: só loga quando enviou alguma coisa. */
export const runTaskReminderSweep = async (): Promise<TaskReminderSweepReport> => {
  const report = await reconcileTaskReminders();
  if (report.sent > 0) console.log("⏰ (taskReminder) Lembretes de prazo enviados pelo varredor:", report);
  return report;
};
