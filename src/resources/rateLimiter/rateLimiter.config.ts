import { RateLimiterRedis } from "rate-limiter-flexible";
import { getRedisDatabase } from "@resources/database/redis/redis.connection";

export type RateLimitCategory =
  | "auth"
  | "write"
  | "read"
  | "system"
  | "public"
  | "formScreenshotUpload"
  | "externalInviteTokenFailure"
  | "supportContact";

/**
 * Limites por categoria (RDN Rate Limiting, seção 4).
 * Ajustáveis conforme uso real observado em produção.
 */
const CATEGORY_CONFIG: Record<
  RateLimitCategory,
  { points: number; duration: number; keyPrefix: string }
> = {
  auth: { points: 10, duration: 5 * 60, keyPrefix: "ratelimit:auth" },
  write: { points: 60, duration: 60, keyPrefix: "ratelimit:write" },
  read: { points: 300, duration: 60, keyPrefix: "ratelimit:read" },
  system: { points: 1000, duration: 60, keyPrefix: "ratelimit:system" },
  // Área pública (visitante anônimo, chave = IP): mais apertado que "read" porque
  // não exige login. Uma navegação normal faz poucas chamadas por página.
  public: { points: 120, duration: 60, keyPrefix: "ratelimit:public" },
  // 45s = metade do debounce de 90s do client (RDN Segurança Form Builder,
  // P0.2) — impõe o mesmo teto sem brigar com latência/rede legítima.
  formScreenshotUpload: { points: 1, duration: 45, keyPrefix: "ratelimit:form-screenshot" },
  // Magic link do avaliador externo: só as tentativas com token INVÁLIDO consomem (RDN-4 §8: 10/IP/hora).
  externalInviteTokenFailure: { points: 10, duration: 60 * 60, keyPrefix: "ratelimit:external-invite-fail" },
  // Ajuda → Contato (público, cada envio vira um e-mail para o suporte): 5/IP/hora contra spam.
  supportContact: { points: 5, duration: 60 * 60, keyPrefix: "ratelimit:support-contact" },
};

// Instanciação preguiçosa: as rotas (e, portanto, os middlewares) são
// importadas antes da conexão com o Redis ser estabelecida em server.ts,
// então o storeClient só pode ser obtido na primeira consulta em tempo de requisição.
const limiters = new Map<RateLimitCategory, RateLimiterRedis>();

export const getRateLimiter = (category: RateLimitCategory): RateLimiterRedis => {
  const cached = limiters.get(category);
  if (cached) return cached;

  const { points, duration, keyPrefix } = CATEGORY_CONFIG[category];

  const limiter = new RateLimiterRedis({
    storeClient: getRedisDatabase(), // conexão "general-cache" compartilhada — nunca criar conexão própria aqui
    points,
    duration,
    keyPrefix,
  });

  limiters.set(category, limiter);
  return limiter;
};
