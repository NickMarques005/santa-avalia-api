import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';

import { errorManagementMiddleware } from './middlewares/errorManagement.middleware';
import rootRoutes from "./routes";
import { ForbiddenError } from './utils/errors';

const app = express();

// Atrás de proxy/CDN (deploy), `req.ip` seria o IP do proxy e o rate limit por IP (rotas públicas e de
// auth) viraria um limite GLOBAL compartilhado por todos os visitantes. `TRUST_PROXY` = nº de proxies
// confiáveis na frente do app (ex.: "1"). Sem a variável, o comportamento permanece o mesmo de antes.
const trustProxyHops = Number(process.env.TRUST_PROXY);
if (Number.isInteger(trustProxyHops) && trustProxyHops > 0) {
  app.set('trust proxy', trustProxyHops);
}

const allowedOrigins = [
  process.env.FRONTEND_BASE_URL, // app principal
  process.env.FRONTEND_AUTH_URL, // app de autenticação
  "http://localhost:5173",        // Url de teste,
  "https://localhost:443/"    // Url host de teste
];

// Middlewares
app.use(express.json());
// Express 5 deixa `req.body` undefined quando a requisição não tem corpo (ex.: DELETE) e um
// `const { x } = req.body` viraria TypeError (500). Sempre um objeto evita essa classe de erro.
app.use((req, _res, next) => {
  req.body ??= {};
  next();
});
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new ForbiddenError('Não possui permissão por CORS.'));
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