/**
 * Loop de manutenção DENTRO do processo da API — a rede de segurança que não depende de nenhum dado no Redis.
 *
 * Por que não um job do BullMQ: o agendador (scheduler) de um job repetível vive no próprio Redis. Se o Redis
 * reiniciar sem persistência (plano gratuito) ou perder chaves com a API no ar, o scheduler some junto e nada mais
 * se cura até alguém reiniciar a API. Um `setInterval` simples não tem essa fragilidade: cada passada consulta o
 * Mongo (a fonte da verdade) e aplica o que estiver pendente. Horário de relógio não importa (não é `cron`).
 *
 * Regras: uma tarefa nunca roda em cima de si mesma; erro em uma tarefa não derruba o processo nem as outras;
 * o timer é `unref()` (não impede a API de encerrar). Toda tarefa registrada aqui PRECISA ser idempotente — com
 * mais de uma instância da API todas executam o loop (mesmo trabalho em duplicidade, sem efeito duplicado).
 */

export interface MaintenanceTask {
  /** Nome único — aparece no log de erro. */
  name: string;
  /** Intervalo mínimo entre o INÍCIO de duas execuções. */
  everyMs: number;
  run: () => Promise<unknown>;
  /** Executa já na primeira passada (no boot) em vez de esperar `everyMs`. */
  runOnBoot?: boolean;
}

interface TaskState {
  task: MaintenanceTask;
  running: boolean;
  /** `null` = nunca rodou e está devida já na próxima passada. */
  lastStartedAt: number | null;
}

/** Resolução do loop: as tarefas têm intervalos de 1 min a 6 h, então 15 s dá precisão de sobra. */
export const MAINTENANCE_TICK_MS = 15_000;
const STOP_WAIT_MS = 5_000;

const tasks = new Map<string, TaskState>();
const inFlight = new Set<Promise<void>>();
let timer: NodeJS.Timeout | null = null;

export const registerMaintenanceTask = (task: MaintenanceTask) => {
  tasks.set(task.name, {
    task,
    running: false,
    // Sem `runOnBoot`, a 1ª execução espera `everyMs` a partir do registro.
    lastStartedAt: task.runOnBoot ? null : Date.now(),
  });
};

const execute = (state: TaskState, now: number): Promise<void> => {
  state.running = true;
  state.lastStartedAt = now;
  const promise = (async () => {
    try {
      await state.task.run();
    } catch (err) {
      console.error(`❌ (maintenance) Tarefa "${state.task.name}" falhou:`, err);
    } finally {
      state.running = false;
    }
  })();
  inFlight.add(promise);
  void promise.finally(() => inFlight.delete(promise));
  return promise;
};

/** Uma passada: executa, em paralelo, as tarefas devidas que não estão rodando. Exportada para testes. */
export const runDueMaintenanceTasks = async (now: number = Date.now()): Promise<string[]> => {
  const due = Array.from(tasks.values()).filter(
    (state) => !state.running && (state.lastStartedAt === null || now - state.lastStartedAt >= state.task.everyMs),
  );
  await Promise.all(due.map((state) => execute(state, now)));
  return due.map((state) => state.task.name);
};

/** Liga o loop (idempotente). A 1ª passada roda já, para as tarefas `runOnBoot`. */
export const startMaintenanceLoop = (): boolean => {
  if (timer) return false;
  void runDueMaintenanceTasks();
  timer = setInterval(() => void runDueMaintenanceTasks(), MAINTENANCE_TICK_MS);
  timer.unref();
  return true;
};

/** Desliga o loop e espera (até 5 s) as tarefas em andamento terminarem — chamado no shutdown. */
export const stopMaintenanceLoop = async (): Promise<void> => {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  if (inFlight.size === 0) return;
  await Promise.race([
    Promise.allSettled(Array.from(inFlight)),
    new Promise<void>((resolve) => setTimeout(resolve, STOP_WAIT_MS).unref()),
  ]);
};

/** Só para testes: esquece tudo o que foi registrado. */
export const resetMaintenanceLoopForTests = () => {
  if (timer) clearInterval(timer);
  timer = null;
  tasks.clear();
  inFlight.clear();
};
