import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';

import { errorManagementMiddleware } from './middlewares/errorManagement.middleware';
import rootRoutes from "./routes";

const app = express();

const allowedOrigins = [
  process.env.FRONTEND_BASE_URL, // app principal
  process.env.FRONTEND_AUTH_URL, // app de autenticação
  "http://localhost:5173",        // Url de teste,
  "https://192.168.1.164:443"    // Url host de teste
];

// Middlewares
app.use(express.json());
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error('Não possui permissão por CORS (Cross Origin) para acessar essa API.'));
    }
  },
  credentials: true,
}));
app.use(cookieParser());

// Rotas da API Principal
app.use('/api', rootRoutes);

// Health check
app.get('/', (req, res) => {
    res.send('Servidor Santa Avalia rodando...');
});

// Middleware de erros
app.use(errorManagementMiddleware);

export default app;