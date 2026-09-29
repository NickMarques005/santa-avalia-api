import { Request, Response, NextFunction } from "express";
import { RateLimiterRes } from "rate-limiter-flexible";
import { getRateLimiter, RateLimitCategory } from "@resources/rateLimiter/rateLimiter.config";
import { handleError } from "../utils/handlers/response/responseHandler";

/**
 * "ip"   -> sempre usa req.ip (rotas de auth pré-login, RDN seção 3)
 * "user" -> usa req.user.uid quando disponível; cai para req.ip quando a
 *           requisição não está autenticada (ex: rota pública ou sem sessão)
 */
type RateLimitKeyStrategy = "ip" | "user";

const resolveKey = (
  req: Request,
  strategy: RateLimitKeyStrategy,
): { type: "ip" | "user"; value: string } => {
  if (strategy === "user" && req.user?.uid) {
    return { type: "user", value: req.user.uid };
  }

  return { type: "ip", value: req.ip || "unknown" };
};

const consumeAndRespond = async (
  category: RateLimitCategory,
  strategy: RateLimitKeyStrategy,
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const { type, value } = resolveKey(req, strategy);
  const key = `${type}:${value}`;

  try {
    const limiter = getRateLimiter(category);
    await limiter.consume(key);
    next();
  } catch (rejection) {
    if (rejection instanceof RateLimiterRes) {
      const retryAfter = Math.max(1, Math.ceil(rejection.msBeforeNext / 1000));
      res.setHeader("Retry-After", String(retryAfter));
      handleError({
        res,
        status: 429,
        error: `Muitas tentativas. Tente novamente em ${retryAfter} segundo${retryAfter === 1 ? "" : "s"}.`,
        code: "TOO_MANY_REQUESTS",
        data: { retryAfter },
      });
      return;
    }

    // Falha técnica (ex: Redis indisponível) não deve derrubar a aplicação:
    // deixa a requisição passar e registra o erro para investigação.
    console.error("Erro no rate limiting:", rejection);
    next();
  }
};

/**
 * Middleware de rate limiting para uma categoria fixa (RDN Rate Limiting,
 * seção 4). Usado nas rotas de AUTH (chave = ip) e SISTEMA (chave = ip).
 * Deve ser aplicado APÓS isAuthenticatedMiddleware quando strategy = "user",
 * para que req.user já esteja populado.
 */
export const rateLimitMiddleware = (
  category: RateLimitCategory,
  strategy: RateLimitKeyStrategy,
) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    void consumeAndRespond(category, strategy, req, res, next);
  };
};

/**
 * Middleware de rate limiting para rotas autenticadas cuja categoria
 * (ESCRITA ou LEITURA) depende do verbo HTTP da requisição (RDN seção 2):
 * GET/HEAD -> LEITURA (300/min), demais métodos -> ESCRITA (60/min).
 * Chave sempre por userId, com fallback para IP (RDN seção 3).
 */
export const apiRateLimitMiddleware = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const category: RateLimitCategory =
    req.method === "GET" || req.method === "HEAD" ? "read" : "write";
  void consumeAndRespond(category, "user", req, res, next);
};

/** Rotas de AUTH pré-login (login, cadastro, reset de senha, SSO, reativação) — chave = IP */
export const authRateLimitMiddleware = rateLimitMiddleware("auth", "ip");

/** Rotas de sistema/dev não expostas a tráfego de usuário final — chave = IP */
export const systemRateLimitMiddleware = rateLimitMiddleware("system", "ip");
