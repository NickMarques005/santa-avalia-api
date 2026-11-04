import { NextFunction, Request, Response } from "express";

/** TTL do cache compartilhado (CDN/proxy/navegador) das leituras públicas. */
const PUBLIC_MAX_AGE_SECONDS = 60;
/** Janela em que uma resposta vencida ainda pode ser servida enquanto revalida. */
const PUBLIC_STALE_WHILE_REVALIDATE_SECONDS = 120;

/**
 * Cache HTTP das leituras públicas (GET). O Redis é descartável neste projeto,
 * então o cache fica na borda: `Cache-Control` + ETag (o Express já gera o ETag).
 *
 * A resposta varia com a sessão (um logado também enxerga eventos `internal`):
 *  - sem cookie de sessão → resposta idêntica para todos, pode ser compartilhada;
 *  - com cookie → `private, no-store`, para nunca vazar conteúdo `internal` num
 *    cache compartilhado.
 * `Vary: Cookie` garante que um cache intermediário não misture as duas variantes.
 *
 * A decisão usa só a presença do cookie (não `req.user`), então a ordem em relação
 * ao `optionalAuthMiddleware` não importa. Respostas de erro (404/429/5xx) nunca são
 * cacheadas: um 404 de evento ainda não publicado não pode ficar preso na borda.
 */
export const publicCacheMiddleware = (req: Request, res: Response, next: NextFunction): void => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();

  res.setHeader("Vary", "Cookie");

  const hasSession = Boolean(req.cookies?.__session || req.cookies?.session);
  const cacheControl = hasSession
    ? "private, no-store"
    : `public, max-age=${PUBLIC_MAX_AGE_SECONDS}, stale-while-revalidate=${PUBLIC_STALE_WHILE_REVALIDATE_SECONDS}`;
  res.setHeader("Cache-Control", cacheControl);

  // Todas as respostas (sucesso e erro) saem por `res.json`; no erro, troca o header.
  const originalJson = res.json.bind(res);
  res.json = (body?: unknown) => {
    if (res.statusCode >= 400) res.setHeader("Cache-Control", "no-store");
    return originalJson(body);
  };

  next();
};
