import type { Worker } from "bullmq";

/**
 * Registro dos workers BullMQ em execução neste processo, para o shutdown poder fechá-los
 * (`worker.close()` espera o job em andamento terminar antes de soltar a conexão compartilhada do Redis —
 * sem isso, um deploy/restart no meio de uma transição de evento interrompe o job pela metade).
 */
const workers: Worker[] = [];

export const trackWorker = <T extends Worker>(worker: T): T => {
  workers.push(worker);
  return worker;
};

export const closeAllWorkers = async (): Promise<number> => {
  const closing = workers.splice(0, workers.length);
  const results = await Promise.allSettled(closing.map((worker) => worker.close()));
  results.forEach((result, index) => {
    if (result.status === "rejected") {
      console.error(`❌ (worker) Falha ao fechar o worker "${closing[index].name}":`, result.reason);
    }
  });
  return closing.length;
};
