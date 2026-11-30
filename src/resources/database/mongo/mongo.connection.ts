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
        // Conexão ociosa no pool é descartada em 60 s: a rede (NAT/firewall) derruba o socket parado e o driver só
        // descobre na próxima query, que falha com `read ECONNRESET` cru — sem MongoNetworkError o driver não refaz a leitura.
        const db = await mongoose.connect(dbURI, { maxIdleTimeMS: 60_000 });

        console.log(`✅ (database) Conectado ao MongoDB: ${db.connection.name}`);
        console.log(`🌐 (database) Namespace: ${db.connection.db?.namespace}`);
        initializeMongoChangeStreams(); // <-- Inicializa os ChangeStreams após conexão
    } catch (error) {
        console.error('(database) Erro ao conectar ao MongoDB:', error);
        process.exit(1);
    }
};