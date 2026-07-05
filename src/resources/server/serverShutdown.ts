
import { closeAllRedisConnections } from "@resources/database/redis/redis.connection";
import http from "http";
import https from "https";

export const registerServerShutdownProcess = (server: http.Server | https.Server) => {
  const shutdown = async () => {
    console.log("\n🛑 Encerrando servidor gracefully...");

    await closeAllRedisConnections();

    server.close(() => {
      console.log("✅ Servidor HTTP/HTTPS fechado");
      process.exit(0);
    });

    setTimeout(() => {
      console.error("❌ Forçando exit após timeout");
      process.exit(1);
    }, 10000);
  };

  process.on("SIGINT", shutdown);   // Ctrl+C
  process.on("SIGTERM", shutdown);  // Kill padrão
  process.once("SIGUSR2", async () => {  // Nodemon restart
    await closeAllRedisConnections();
    process.kill(process.pid, "SIGUSR2"); // Deixa nodemon continuar o restart
  });
};