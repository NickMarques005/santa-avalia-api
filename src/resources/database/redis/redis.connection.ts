import { ENV } from "@config/environment";
import Redis from "ioredis";

/**
 * TCP keep-alive com sonda a cada 30 s nas conexões do Redis: no Redis Cloud a conexão ociosa entre jobs horários
 * era derrubada pela rede e o job seguinte falhava com `read ECONNRESET` (5 falhas em 55 dias, sempre na hora do
 * job). Com a sonda a conexão não fica "ociosa" para o caminho de rede; se cair mesmo assim, o ioredis reconecta
 * sozinho e os jobs de manutenção têm `attempts: 3` (ver `queueFactory`).
 */
const KEEP_ALIVE_MS = 30_000;

let redis: Redis;
let bullMQConnection: Redis | null = null; // conexão única compartilhada por todos os workers/filas BullMQ

/**
 * Conexão do Redis para uso comum (cache, sessões, pub/sub, etc)
 */
export const connectRedisDatabase = async (): Promise<Redis> => {
  if (!ENV.REDIS_URL) {
    console.error("❌ REDIS_URL não foi definida no .env");
    process.exit(1);
  }

  redis = new Redis(ENV.REDIS_URL, {
    connectionName: `general-cache:${process.pid}`,
    keepAlive: KEEP_ALIVE_MS,
  });

  return new Promise((resolve, reject) => {
    redis.on("connect", () => {
      console.log("✅ (redis) Conectado com sucesso ao Redis Cloud");
      resolve(redis);
    });

    redis.on("error", (err) => {
      console.error("❌ (redis) Erro ao conectar ao Redis:", err);
      reject(err);
    });
  });
};

export const getRedisDatabase = () => {
  if (!redis) {
    throw new Error(
      "Redis não está conectado. Faça a conexão no banco primeiro.",
    );
  }

  return redis;
};

/**
 * Conexão dedicada para BullMQ (com configuração exigida).
 * Compartilhada (singleton) entre todos os workers e filas para evitar
 * esgotar o limite de conexões simultâneas do Redis Cloud.
 */
export const getBullMQRedisConnection = () => {
  if (!ENV.REDIS_URL) {
    throw new Error("❌ REDIS_URL não foi definida no .env");
  }

  if (!bullMQConnection) {
    bullMQConnection = new Redis(ENV.REDIS_URL, {
      connectionName: `bullmq-shared:${process.pid}`,
      keepAlive: KEEP_ALIVE_MS,
      maxRetriesPerRequest: null, // ESSENCIAL para BullMQ
      enableReadyCheck: false, // recomendado pelo BullMQ
    });
  }

  return bullMQConnection;
};

export const closeAllRedisConnections = async () => {
  // Fechar conexão BullMQ compartilhada
  const bullMQClosed = bullMQConnection ? 1 : 0;
  if (bullMQConnection) {
    await bullMQConnection.quit();
    bullMQConnection = null;
  }
  console.log(`✅ ${bullMQClosed} conexão BullMQ fechada`);

  // Fechar conexão principal
  if (redis) {
    await redis.quit();
    console.log("✅ Redis principal desconectado");
  }
};
