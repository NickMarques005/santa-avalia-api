import { connectMongoDatabase } from "./database/mongo/mongo.connection";
import { connectRedisDatabase } from "./database/redis/redis.connection";
import { initializeFirebase } from "./firebase/config/firebase_config";
import { initializeWorkers } from "./queues/workers";

export const initializeServerServices = async () => {
    await connectMongoDatabase();           // Conecta ao banco de dados MongoDB
    await connectRedisDatabase();           // Conecta ao banco de dados Redis
    await initializeFirebase();             // Inicializa o serviço Firebase da aplicação
    await initializeWorkers();              // Inicialização dos Workers de fila
};