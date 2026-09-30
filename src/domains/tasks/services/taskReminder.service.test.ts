import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Lembrete de prazo de tarefa com o Mongo SUBSTITUÍDO por uma coleção em memória que respeita as condições dos
 * filtros usadas pelo serviço (claim atômico: só passa com `dueReminderSentAt` nulo, tarefa ativa e prazo vencido).
 */

type FakeTask = Record<string, any>;
const db = vi.hoisted(() => ({ tasks: [] as FakeTask[] }));

vi.mock("../models/task.model", () => {
  const same = (a: unknown, b: unknown) =>
    a instanceof Date || b instanceof Date ? new Date(a as never).getTime() === new Date(b as never).getTime() : String(a) === String(b);
  const time = (v: unknown) => new Date(v as never).getTime();

  const matches = (doc: FakeTask, filter: Record<string, any>): boolean =>
    Object.entries(filter).every(([key, cond]) => {
      const value = doc[key];
      if (cond === null) return value == null;
      if (cond instanceof Date || typeof cond !== "object") return same(value, cond);
      return Object.entries(cond as Record<string, any>).every(([op, arg]) => {
        switch (op) {
          case "$nin": return !(arg as unknown[]).includes(value);
          case "$ne": return arg === null ? value != null : !same(value, arg);
          case "$lte": return value != null && time(value) <= time(arg);
          case "$gte": return value != null && time(value) >= time(arg);
          default: throw new Error(`operador não suportado no fake: ${op}`);
        }
      });
    });

  const chain = (compute: () => unknown) => {
    const c: any = { select: () => c, limit: () => c, lean: () => c, exec: async () => compute() };
    return c;
  };

  return {
    TaskModel: {
      findOneAndUpdate: vi.fn((filter: Record<string, any>, update: { $set: FakeTask }) =>
        chain(() => {
          const task = db.tasks.find((t) => matches(t, filter));
          if (!task) return null;
          Object.assign(task, update.$set);
          return structuredClone(task);
        }),
      ),
      updateOne: vi.fn((filter: Record<string, any>, update: { $set: FakeTask }) =>
        chain(() => {
          const task = db.tasks.find((t) => matches(t, filter));
          if (task) Object.assign(task, update.$set);
          return { modifiedCount: task ? 1 : 0 };
        }),
      ),
      find: vi.fn((filter: Record<string, any>) => chain(() => db.tasks.filter((t) => matches(t, filter)).map((t) => structuredClone(t)))),
    },
  };
});
vi.mock("@resources/queues/workers/notifications/notification.job", () => ({
  addNotificationJob: vi.fn(async () => undefined),
}));

import { addNotificationJob } from "@resources/queues/workers/notifications/notification.job";
import { TaskModel } from "../models/task.model";
import {
  TASK_REMINDER_SWEEP_WINDOW_MS,
  reconcileTaskReminders,
  runTaskReminderSweep,
  sendTaskDueReminder,
} from "./taskReminder.service";

const NOW = new Date("2026-10-10T12:00:00.000Z");
const MIN = 60_000;
const HOUR = 60 * MIN;
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs);

const task = (over: FakeTask = {}): FakeTask => ({
  _id: "t1",
  title: "Enviar relatório",
  isDeleted: false,
  status: "todo",
  scope: "event",
  eventId: "e1",
  assignees: ["u1", "u2"],
  createdBy: "creator",
  dueDate: at(-1 * MIN),
  dueReminderSentAt: null,
  ...over,
});
const stored = (id = "t1") => db.tasks.find((t) => t._id === id)!;
const notifiedUsers = () => vi.mocked(addNotificationJob).mock.calls.map(([job]) => job.userId).sort();

beforeEach(() => {
  vi.clearAllMocks();
  db.tasks = [task()];
});

describe("sendTaskDueReminder", () => {
  it("avisa cada responsável, marca o envio e usa dedupeKey pelo prazo", async () => {
    expect(await sendTaskDueReminder("t1", NOW)).toBe(true);

    expect(notifiedUsers()).toEqual(["u1", "u2"]);
    expect(stored().dueReminderSentAt).toEqual(NOW);
    const [job] = vi.mocked(addNotificationJob).mock.calls[0];
    expect(job).toMatchObject({
      type: "task",
      title: "Tarefa atrasada",
      dedupeKey: `task-due:t1:${stored().dueDate.getTime()}`,
      content: { taskId: "t1", taskTitle: "Enviar relatório", eventId: "e1", kind: "overdue" },
    });
  });

  it("o claim é atômico: job preciso e varredor simultâneos notificam uma única vez", async () => {
    const results = await Promise.all([sendTaskDueReminder("t1", NOW), sendTaskDueReminder("t1", NOW)]);

    expect(results.filter(Boolean)).toHaveLength(1);
    expect(notifiedUsers()).toEqual(["u1", "u2"]); // 2 destinatários × 1 vencedor
  });

  it("um segundo disparo depois do envio não faz nada", async () => {
    await sendTaskDueReminder("t1", NOW);
    vi.mocked(addNotificationJob).mockClear();

    expect(await sendTaskDueReminder("t1", at(5 * MIN))).toBe(false);
    expect(addNotificationJob).not.toHaveBeenCalled();
  });

  it.each([
    ["concluída", { status: "done" }],
    ["cancelada", { status: "cancelled" }],
    ["removida", { isDeleted: true }],
    ["sem prazo", { dueDate: null }],
    ["já avisada", { dueReminderSentAt: at(-30 * MIN) }],
  ])("tarefa %s não gera aviso", async (_label, over) => {
    db.tasks = [task(over)];
    expect(await sendTaskDueReminder("t1", NOW)).toBe(false);
    expect(addNotificationJob).not.toHaveBeenCalled();
  });

  it("tarefa inexistente: no-op", async () => {
    expect(await sendTaskDueReminder("outra", NOW)).toBe(false);
  });

  it("prazo ainda no futuro: job VELHO (prazo adiado) não dispara cedo nem queima o lembrete do prazo novo", async () => {
    db.tasks = [task({ dueDate: at(2 * HOUR) })];

    expect(await sendTaskDueReminder("t1", NOW)).toBe(false);
    expect(stored().dueReminderSentAt).toBeNull();
    expect(addNotificationJob).not.toHaveBeenCalled();
  });

  it("tolera 2 s de folga de relógio (job que dispara um instante antes do prazo)", async () => {
    db.tasks = [task({ dueDate: at(1_000) })];
    expect(await sendTaskDueReminder("t1", NOW)).toBe(true);
    const [job] = vi.mocked(addNotificationJob).mock.calls[0];
    expect(job.content).toMatchObject({ kind: "due_soon" });

    db.tasks = [task({ dueDate: at(5_000) })];
    expect(await sendTaskDueReminder("t1", NOW)).toBe(false);
  });

  it("tarefa pessoal avisa só quem criou; sem assignees cai no criador; destinatários repetidos não duplicam", async () => {
    db.tasks = [task({ scope: "personal", assignees: ["x"] })];
    await sendTaskDueReminder("t1", NOW);
    expect(notifiedUsers()).toEqual(["creator"]);

    vi.mocked(addNotificationJob).mockClear();
    db.tasks = [task({ assignees: [] })];
    await sendTaskDueReminder("t1", NOW);
    expect(notifiedUsers()).toEqual(["creator"]);

    vi.mocked(addNotificationJob).mockClear();
    db.tasks = [task({ assignees: ["u1", "u1", "u2"] })];
    await sendTaskDueReminder("t1", NOW);
    expect(notifiedUsers()).toEqual(["u1", "u2"]);
  });

  it("sem ninguém para avisar, mantém o claim e não enfileira nada", async () => {
    db.tasks = [task({ scope: "event", assignees: [], createdBy: null })];
    expect(await sendTaskDueReminder("t1", NOW)).toBe(true);
    expect(addNotificationJob).not.toHaveBeenCalled();
    expect(stored().dueReminderSentAt).toEqual(NOW);
  });

  it("Redis fora (NENHUM aviso enfileirado): devolve o claim e o varredor tenta de novo depois", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(addNotificationJob).mockRejectedValue(new Error("redis fora"));

    expect(await sendTaskDueReminder("t1", NOW)).toBe(false);
    expect(stored().dueReminderSentAt).toBeNull();

    vi.mocked(addNotificationJob).mockResolvedValue(undefined);
    expect(await sendTaskDueReminder("t1", at(MIN))).toBe(true);
    expect(stored().dueReminderSentAt).toEqual(at(MIN));
  });

  it("falha PARCIAL (um aviso entrou na fila): mantém o claim para não duplicar quem já recebeu", async () => {
    vi.mocked(addNotificationJob).mockRejectedValueOnce(new Error("falhou")).mockResolvedValueOnce(undefined);

    expect(await sendTaskDueReminder("t1", NOW)).toBe(true);
    expect(stored().dueReminderSentAt).toEqual(NOW);
  });
});

describe("reconcileTaskReminders (varredor do loop de manutenção)", () => {
  it("envia o que venceu dentro da janela e ficou sem aviso (Redis perdeu o job)", async () => {
    db.tasks = [task({ _id: "a", dueDate: at(-10 * MIN) }), task({ _id: "b", dueDate: at(-3 * HOUR), assignees: ["u9"] })];

    expect(await reconcileTaskReminders(NOW)).toEqual({ candidates: 2, sent: 2 });
    expect(stored("a").dueReminderSentAt).toEqual(NOW);
    expect(stored("b").dueReminderSentAt).toEqual(NOW);
  });

  it("ignora prazo mais antigo que a janela de 12 h (tarefa antiga/anterior ao campo não gera enxurrada)", async () => {
    db.tasks = [task({ _id: "velha", dueDate: new Date(NOW.getTime() - TASK_REMINDER_SWEEP_WINDOW_MS - MIN) })];

    expect(await reconcileTaskReminders(NOW)).toEqual({ candidates: 0, sent: 0 });
    expect(addNotificationJob).not.toHaveBeenCalled();
  });

  it("não reavisa quem já foi avisado nem tarefa concluída/cancelada/removida/futura", async () => {
    db.tasks = [
      task({ _id: "avisada", dueReminderSentAt: at(-5 * MIN) }),
      task({ _id: "done", status: "done" }),
      task({ _id: "cancel", status: "cancelled" }),
      task({ _id: "del", isDeleted: true }),
      task({ _id: "futura", dueDate: at(HOUR) }),
    ];

    expect(await reconcileTaskReminders(NOW)).toEqual({ candidates: 0, sent: 0 });
  });

  it("uma tarefa que falha não impede as demais", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    db.tasks = [task({ _id: "a" }), task({ _id: "b" })];
    vi.mocked(TaskModel.findOneAndUpdate).mockImplementationOnce(() => {
      throw new Error("mongo caiu");
    });

    const report = await reconcileTaskReminders(NOW);

    expect(report.candidates).toBe(2);
    expect(report.sent).toBe(1);
  });

  it("é idempotente: duas passadas seguidas só enviam uma vez", async () => {
    await reconcileTaskReminders(NOW);
    vi.mocked(addNotificationJob).mockClear();

    expect(await reconcileTaskReminders(at(MIN))).toEqual({ candidates: 0, sent: 0 });
    expect(addNotificationJob).not.toHaveBeenCalled();
  });

  it("runTaskReminderSweep só loga quando enviou algo", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    db.tasks = [];
    await runTaskReminderSweep();
    expect(log).not.toHaveBeenCalled();
  });
});
