import mongoose from 'mongoose';
import { ENV } from '../../../config/environment';
import { initializeMongoChangeStreams } from './mongo.changeStreams';

export const connectMongoDatabase = async () => {
    const dbURI = ENV.MONGO_URI;

    if (!dbURI) {
        console.error("A URI do banco de dados não foi configurada devidamente...");
        process.exit(1);
    }

    try {
        const db = await mongoose.connect(dbURI);

        console.log(`✅ (database) Conectado ao MongoDB: ${db.connection.name}`);
        console.log(`🌐 (database) Namespace: ${db.connection.db?.namespace}`);
        initializeMongoChangeStreams(); // <-- Inicializa os ChangeStreams após conexão
    } catch (error) {
        console.error('(database) Erro ao conectar ao MongoDB:', error);
        process.exit(1);
    }
};