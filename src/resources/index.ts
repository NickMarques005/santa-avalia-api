import { initializeStorage } from "./storage/initializeStorage";
import { connectMongoDatabase } from "./database/mongo/mongo.connection";
import { connectRedisDatabase } from "./database/redis/redis.connection";
import { initializeFirebase } from "./firebase/config/firebase.config";
import { initializeWorkers } from "./queues/workers";
import { initializeSocket } from "./socket";
import { initializeFormYjsServer } from "./yjs";
import { backfillMissingProjectSlugs } from "@domains/projects/services/projectSlugBackfill.service";
import { Server as HttpServer } from "http";
import { Server as HttpsServer } from "https";

/**
 * Inicializa todos os serviços essenciais do servidor.
 *
 * Conecta ao MongoDB, Redis, configura Firebase e o storage (Cloudflare R2),
 * e inicializa workers BullMQ para tarefas assíncronas.
 *
 * Deve ser chamado no início da aplicação (no server.ts).
 */
export const initializeServerServices = async (server: HttpServer | HttpsServer) => {
  await connectMongoDatabase();   // Conecta ao MongoDB                         (Banco de dados principal da aplicação)
  await backfillMissingProjectSlugs().catch((err) => console.error("(initializeServerServices) Falha no backfill de slugs de projetos:", err));
  await connectRedisDatabase();   // Conecta ao Redis                           (Cache e mensageria via BullMQ)
  await initializeFirebase();     // Inicializa o Firebase                      (Serviço de autenticação via tokens/session)
  await initializeStorage();      // Inicializa o storage (Cloudflare R2)       (Armazenamento e entrega de imagens)
  await initializeWorkers();      // Inicializa os Workers de fila              (Processamento assíncrono via BullMQ)
  initializeSocket(server);
  initializeFormYjsServer(server);
};