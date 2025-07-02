import { ENV } from '@config/environment';
import Redis from 'ioredis';

let redis: Redis;

/**
 * Conexão do Redis para uso comum (cache, sessões, pub/sub, etc)
 */
export const connectRedisDatabase = async (): Promise<Redis> => {
    if (!ENV.REDIS_URL) {
        console.error('❌ REDIS_URL não foi definida no .env');
        process.exit(1);
    }

    redis = new Redis(ENV.REDIS_URL);

    return new Promise((resolve, reject) => {
        redis.on('connect', () => {
            console.log('✅ (redis) Conectado com sucesso ao Redis Cloud');
            resolve(redis);
        });

        redis.on('error', (err) => {
            console.error('❌ (redis) Erro ao conectar ao Redis:', err);
            reject(err);
        });
    });
};

export const getRedisDatabase = () => {
    if (!redis) {
        throw new Error('Redis não está conectado. Faça a conexão no banco primeiro.');
    }

    return redis;
};

/**
* Conexão dedicada para BullMQ (com configuração exigida)
*/ 
export const getBullMQRedisConnection = () => {
    if (!ENV.REDIS_URL) {
        throw new Error('❌ REDIS_URL não foi definida no .env');
    }

    return new Redis(ENV.REDIS_URL, {
        maxRetriesPerRequest: null,   // ESSENCIAL para BullMQ
        enableReadyCheck: false       // recomendado pelo BullMQ
    });
};