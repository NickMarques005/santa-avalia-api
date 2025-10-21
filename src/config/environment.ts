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

export const ENV = {
    MONGO_URI: process.env.MONGO_URI,
    PORT: process.env.PORT,
    REDIS_URL: process.env.REDIS_URL,
    FIREBASE_API_KEY: process.env.FIREBASE_API_KEY
};