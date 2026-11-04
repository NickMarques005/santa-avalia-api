import { Request, Response, NextFunction } from "express";
import { firebaseAuthService } from "../resources/firebase";
import { asyncHandler } from "../utils/handlers/async/asyncHandler";
import { BASE_COOKIE_OPTIONS } from "@domains/auth/constants/session.constant";
import { resolveLiveSession } from "@domains/sessions/internal/resolveLiveSession.internal.service";

/**
 * Middleware opcional de autenticação:
 * - Se existir cookie de sessão, tenta verificar e coloca decodedClaims em req.user.
 * - Se não existir cookie, apenas continua (req.user ficará undefined).
 * - Se existir cookie, mas for inválido/expirado -> limpa cookie e continua.
 *
 * Para rotas públicas que desejam detectar usuário autenticado quando houver.
 */
export const optionalAuthMiddleware = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const sessionCookie = req.cookies?.__session || req.cookies?.session || "";

      if (!sessionCookie) {
        // sem sessão: rota pública — continua sem erro
        return next();
      }

      // se tiver cookie, tentar validar
      try {
        const decodedClaims = await firebaseAuthService.sessionCookies.verifySessionCookie(sessionCookie);
        // sessão encerrada no banco (revogada/expirada) → segue anônimo, como cookie inválido
        if (!(await resolveLiveSession(req.cookies?.__sessionId, decodedClaims.uid))) throw new Error("sessão encerrada");
        (req as any).user = decodedClaims;
        return next();
      } catch (innerErr) {
        // cookie inválido/expirado: limpar cookie e seguir não autenticado
        console.warn("optionalAuthMiddleware: sessão inválida/expirada - limpando cookie", innerErr);
        if (req.cookies?.__session) {
          res.clearCookie("__session", BASE_COOKIE_OPTIONS);
          res.clearCookie("__sessionId", BASE_COOKIE_OPTIONS);
        }
        // não retornar erro, apenas continua como usuário anônimo
        return next();
      }
    } catch (err) {
      // caso raro de erro inesperado — log e next() como fallback para não quebrar rota pública
      console.error("optionalAuthMiddleware erro inesperado:", err);
      return next();
    }
  }
);