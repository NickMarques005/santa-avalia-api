import express from 'express';
import { ENV } from './config/environment';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import databaseConnection from './resources/database/connection';                      // Configuração das variáveis do ambiente do servidor
import mainRoutes from "./routes/mainRoutes";
import "./resources/firebase/config/firebase_config";  // Inicialização do Firebase Admin

const app = express();                  // Criação de uma aplicação Express
const PORT = ENV.PORT || 5000;          // Porta do servidor

app.use(express.json());

app.use(cors({
    origin: process.env.FRONTEND_BASE_URL,
    credentials: true
}));

app.use(cookieParser());

/*
    Conexão do banco de dados Santa Avalia
*/
databaseConnection.connectDatabase();

app.use("/api", mainRoutes);

app.get('/', (req, res) => {
    res.send('Servidor Santa Avalia rodando...');
});

app.listen(PORT, () => {
    console.log(`🚀 Servidor rodando na porta ${PORT}`);
});