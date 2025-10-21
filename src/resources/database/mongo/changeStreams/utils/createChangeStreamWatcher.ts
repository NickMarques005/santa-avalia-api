import { Model, Document } from "mongoose";
import {
  ChangeStream,
  ChangeStreamDocument,
  ChangeStreamInsertDocument,
  ChangeStreamUpdateDocument,
  ChangeStreamDeleteDocument,
} from "mongodb";

// Tipos de eventos de stream
export interface ChangeHandlers<T extends Document> {
  onInsert?: (change: ChangeStreamInsertDocument<ChangeStreamDocument<T>>) => Promise<void>;
  onUpdate?: (change: ChangeStreamUpdateDocument<ChangeStreamDocument<T>>) => Promise<void>;
  onDelete?: (change: ChangeStreamDeleteDocument<ChangeStreamDocument<T>>) => Promise<void>;
}

// Configurações extras para cada watcher
interface WatchOptions {
  retryTimeoutMs?: number; // tempo entre tentativas de restart (default: 3000)
  logPrefix?: string; // usado em logs para identificar o watcher
}

// Controlador de stream (para permitir parada manual)
interface StreamControl {
  stop: () => void;
}

// Armazena referências para reinício automático e cancelamento
const activeStreams = new Map<string, StreamControl>();

/**
 * Inicia e gerencia um ChangeStream com reinício automático.
 */
export const watchChangeStream = <T extends Document>(
  model: Model<T>,
  modelName: string,
  handlers: ChangeHandlers<T>,
  options: WatchOptions = {}
): StreamControl => {
  const retryTimeoutMs = options.retryTimeoutMs ?? 3000;
  const logPrefix = `[changeStream:${modelName}]`;

  let stream: ChangeStream<ChangeStreamDocument<T>> | null = null;
  let stopped = false;

  const startWatcher = () => {
    if (stopped) return;

    console.log(`${logPrefix} Iniciando watcher...`);
    stream = model.watch([], { fullDocument: "updateLookup" });

    stream.on("change", async (change) => {
      try {
        switch (change.operationType) {
          case "insert":
            await handlers.onInsert?.(change);
            break;
          case "update":
            await handlers.onUpdate?.(change);
            break;
          case "delete":
            await handlers.onDelete?.(change);
            break;
          default:
            console.warn(`${logPrefix} Operação ignorada: ${change.operationType}`);
        }
      } catch (err) {
        console.error(`${logPrefix} Erro ao processar change:`, err);
      }
    });

    stream.on("error", (err) => {
      console.error(`${logPrefix} Erro no stream:`, err);
      restartWatcher();
    });

    stream.on("close", () => {
      console.warn(`${logPrefix} Stream encerrado`);
      restartWatcher();
    });
  };

  const restartWatcher = () => {
    if (stopped) return;

    console.log(`${logPrefix} Reiniciando watcher em ${retryTimeoutMs}ms...`);
    setTimeout(() => {
      closeStream();
      startWatcher();
    }, retryTimeoutMs);
  };

  const closeStream = () => {
    try {
      stream?.removeAllListeners();
      stream?.close();
    } catch (err) {
      console.warn(`${logPrefix} Erro ao fechar stream:`, err);
    }
    stream = null;
  };

  const stop = () => {
    console.log(`${logPrefix} Parando watcher.`);
    stopped = true;
    closeStream();
    activeStreams.delete(modelName);
  };

  // Armazena o controle atual
  activeStreams.set(modelName, { stop });

  // Inicializa o watcher pela primeira vez
  startWatcher();

  return { stop };
};

/**
 * Para todos os watchers registrados (ex: durante shutdown do servidor).
 */
export const stopAllWatchers = () => {
  for (const [name, ctrl] of activeStreams.entries()) {
    console.log(`[changeStream:${name}] ⛔ Parando watcher globalmente.`);
    ctrl.stop();
  }
};