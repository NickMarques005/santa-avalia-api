import { ENV } from "./config/environment";
import app from "./app";
import { initializeServerServices } from "./resources";
import https from "https";
import http from "http";
import fs from "fs";
import path from "path";
import { registerServerShutdownProcess } from "@resources/server/serverShutdown";

const PORT = ENV.PORT || 5000;
const certPath = path.resolve(__dirname, "../../../certs");

const hasCertificates =
  fs.existsSync(path.join(certPath, "api.santa-avalia.test-key.pem")) &&
  fs.existsSync(path.join(certPath, "api.santa-avalia.test-cert.pem"));

const startServer = async () => {
  try {
    let server: http.Server | https.Server;

    if (hasCertificates) {
      const httpsOptions = {
        key: fs.readFileSync(path.join(certPath, "api.santa-avalia.test-key.pem")),
        cert: fs.readFileSync(path.join(certPath, "api.santa-avalia.test-cert.pem")),
      };

      server = https.createServer(httpsOptions, app);
      console.log("🔐 [HTTPS] Certificados encontrados. Usando HTTPS.");
    } else {
      server = http.createServer(app);
      console.warn("⚠️  [HTTP] Certificados não encontrados. Usando HTTP.");
    }

    // Inicialização dos serviços com o servidor criado
    await initializeServerServices(server);

    server.listen(PORT, () => {
      const protocol = hasCertificates ? "https" : "http";
      const host = hasCertificates ? "api.santa-avalia.test" : "localhost";
      console.log(
        `🚀 [${protocol.toUpperCase()}] Servidor rodando em ${protocol}://${host}:${PORT}`
      );
    });

    // Procedimento durante desligamento do servidor
    registerServerShutdownProcess(server);
  } catch (error) {
    console.error("❌ Falha ao iniciar o servidor:", error);
    process.exit(1);
  }
};

startServer();
