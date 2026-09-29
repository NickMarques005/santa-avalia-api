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
  "https://localhost:443/"    // Url host de teste
];

// Middlewares
app.use(express.json());
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error('Não possui permissão por CORS.'));
    }
  },
  credentials: true,
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Google-Access-Token', 'Access-Control-Request-Private-Network'],
}));

// Responde o preflight OPTIONS manualmente
app.options(/.*/, (req, res) => {
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Google-Access-Token');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.sendStatus(204);
});

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  next();
});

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