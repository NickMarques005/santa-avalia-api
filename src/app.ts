import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';

import { errorManagementMiddleware } from './middlewares/errorManagement.middleware';
import rootRoutes from './routes/root.routes';

const app = express();

// Middlewares
app.use(express.json());
app.use(cors({
    origin: process.env.FRONTEND_BASE_URL,
    credentials: true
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