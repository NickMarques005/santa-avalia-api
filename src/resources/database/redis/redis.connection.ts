import { ENV } from "@config/environment";
import Redis from "ioredis";

let redis: Redis;
const bullMQConnections: Redis[] = []; // rastreia todas as conexões BullMQ

/**
 * Conexão do Redis para uso comum (cache, sessões, pub/sub, etc)
 */
export const connectRedisDatabase = async (): Promise<Redis> => {
  if (!ENV.REDIS_URL) {
    console.error("❌ REDIS_URL não foi definida no .env");
    process.exit(1);
  }

  redis = new Redis(ENV.REDIS_URL);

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
 * Conexão dedicada para BullMQ (com configuração exigida)
 */
export const getBullMQRedisConnection = () => {
  if (!ENV.REDIS_URL) {
    throw new Error("❌ REDIS_URL não foi definida no .env");
  }

  const connection = new Redis(ENV.REDIS_URL, {
    maxRetriesPerRequest: null, // ESSENCIAL para BullMQ
    enableReadyCheck: false, // recomendado pelo BullMQ
  });

  bullMQConnections.push(connection); // registra conexão
  return connection;
};

export const closeAllRedisConnections = async () => {
  // Fechar conexões BullMQ
  await Promise.allSettled(bullMQConnections.map((conn) => conn.quit()));
  console.log(`✅ ${bullMQConnections.length} conexões BullMQ fechadas`);

  // Fechar conexão principal
  if (redis) {
    await redis.quit();
    console.log("✅ Redis principal desconectado");
  }
};
