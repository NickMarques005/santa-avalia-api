import { closeAllRedisConnections } from "@resources/database/redis/redis.connection";
import { closeAllWorkers } from "@resources/queues/workers/workerRegistry";
import { stopMaintenanceLoop } from "@resources/maintenance/maintenanceLoop";
import { closeSocketAdapterClients } from "@resources/socket";
import http from "http";
import https from "https";

/**
 * Ordem importa: o loop de manutenção para primeiro (tarefa em andamento termina); os workers precisam terminar o job em andamento (ex.: uma transição de evento) ANTES de a
 * conexão compartilhada do Redis cair — `worker.close()` espera o job atual; o adapter do Socket.io usa
 * conexões próprias.
 */
const closeRedisDependents = async () => {
  await stopMaintenanceLoop();
  const workers = await closeAllWorkers();
  console.log(`✅ ${workers} worker(s) BullMQ fechado(s)`);
  await closeSocketAdapterClients();
  await closeAllRedisConnections();
};

export const registerServerShutdownProcess = (server: http.Server | https.Server) => {
  const shutdown = async () => {
    console.log("\n🛑 Encerrando servidor gracefully...");

    // O timer começa ANTES de fechar os workers: um job travado não pode impedir o processo de sair.
    setTimeout(() => {
      console.error("❌ Forçando exit após timeout");
      process.exit(1);
    }, 10000).unref();

    await closeRedisDependents();

    server.close(() => {
      console.log("✅ Servidor HTTP/HTTPS fechado");
      process.exit(0);
    });
  };

  process.on("SIGINT", shutdown);   // Ctrl+C
  process.on("SIGTERM", shutdown);  // Kill padrão
  process.once("SIGUSR2", async () => {  // Nodemon restart
    await closeRedisDependents();
    process.kill(process.pid, "SIGUSR2"); // Deixa nodemon continuar o restart
  });
};
