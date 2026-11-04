import dotenv from 'dotenv';
import path from 'path';

// Carrega o .env da raiz
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI não está definida no arquivo .env");
}

if (!process.env.PORT) {
    throw new Error("PORT não está definida no arquivo .env");
}

if (!process.env.REDIS_URL) {
    throw new Error("REDIS_URL não está definida no arquivo .env");
}

if (!process.env.FIREBASE_CREDENTIALS_BASE64 || !process.env.FIREBASE_API_KEY) {
    throw new Error ("As variáveis de ambiente firebase (FIREBASE_CREDENTIALS_BASE64 ou FIREBASE_API_KEY) não estão definidas no arquivo .env");
}

if (!process.env.R2_ACCOUNT_ID || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY ||
    !process.env.R2_BUCKET_NAME || !process.env.R2_ENDPOINT) {
    throw new Error("As variáveis de ambiente do Cloudflare R2 (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, R2_ENDPOINT) não estão definidas no arquivo .env");
}

if (!process.env.IMAGEKIT_URL_ENDPOINT) {
    throw new Error("IMAGEKIT_URL_ENDPOINT não está definida no arquivo .env");
}

const isProduction = process.env.NODE_ENV === "production";

// Resolve as URLs de frontend/backend a partir do par _DEV/_PROD conforme NODE_ENV,
// e republica nas variáveis "sem sufixo" para não quebrar quem já lê process.env.FRONTEND_BASE_URL etc.
process.env.FRONTEND_BASE_URL = (isProduction
    ? process.env.FRONTEND_BASE_URL_PROD
    : process.env.FRONTEND_BASE_URL_DEV) ?? "";

process.env.FRONTEND_AUTH_URL = (isProduction
    ? process.env.FRONTEND_AUTH_URL_PROD
    : process.env.FRONTEND_AUTH_URL_DEV) ?? "";

process.env.SERVER_BASE_URL = (isProduction
    ? process.env.SERVER_BASE_URL_PROD
    : process.env.SERVER_BASE_URL_DEV) ?? "";

const numberFromEnv = (raw: string | undefined, fallback: number): number => {
    if (raw === undefined || raw.trim() === "") return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
};

export const ENV = {
    MONGO_URI: process.env.MONGO_URI,
    PORT: process.env.PORT,
    REDIS_URL: process.env.REDIS_URL,
    FIREBASE_API_KEY: process.env.FIREBASE_API_KEY,
    IS_PRODUCTION: isProduction,
    /**
     * `false` = este processo NÃO sobe os workers BullMQ (só enfileira). Permite separar API e workers em
     * processos distintos no futuro; padrão `true` (hoje API e workers rodam juntos).
     */
    WORKERS_ENABLED: process.env.WORKERS_ENABLED !== "false",
    /** `false` desliga o adapter Redis do Socket.io (útil só em dev com uma instância). Padrão `true`. */
    SOCKET_REDIS_ADAPTER: process.env.SOCKET_REDIS_ADAPTER !== "false",
    /**
     * Teto de memória do Redis (MB) usado só para o ALERTA de uso — o Redis Cloud não informa `maxmemory` no INFO.
     * O plano gratuito tem 30 MB (padrão). `0` desliga o alerta de percentual.
     */
    REDIS_MAX_MEMORY_MB: numberFromEnv(process.env.REDIS_MAX_MEMORY_MB, 30),
    /** Teto de armazenamento (MB) mostrado no painel de arquivos — só informativo. O plano gratuito do R2 tem 10 GB (padrão). */
    R2_STORAGE_LIMIT_MB: numberFromEnv(process.env.R2_STORAGE_LIMIT_MB, 10240),
};