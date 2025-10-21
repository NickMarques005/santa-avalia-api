import { Request, Response, NextFunction } from "express";
import { firebaseAuthService } from "../resources/firebase";
import { handleError } from "../utils/handlers/response/responseHandler";
import { asyncHandler } from "../utils/handlers/async/asyncHandler";

export const isAuthenticatedMiddleware = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const sessionCookie =
        req.cookies?.__session || req.cookies?.session || "";

      if (!sessionCookie) {
        return handleError({
          res,
          status: 401,
          error: "Não há sessão de usuário autenticada.",
        });
      }

      const decodedClaims =
        await firebaseAuthService.sessionCookies.verifySessionCookie(
          sessionCookie
        );
      req.user = decodedClaims;
      next();
    } catch (err) {
      console.error("Erro na verificação da autenticação: ", err);

      const error = err as { code?: string; message?: string };

      // Limpa o cookie se houver erro e o cookie existir
      if (req.cookies?.__session) {
        res.clearCookie("__session", {
          path: "/",
          httpOnly: true,
          secure: true,
          sameSite: "strict",
        });
      }

      const isSessionError =
        error.code === "auth/session-cookie-expired" ||
        error.code === "auth/session-cookie-revoked" ||
        error.code === "auth/user-not-found";

      return handleError({
        res,
        status: 401,
        error: isSessionError
          ? "Sessão expirada. Por favor, faça login novamente."
          : "Sessão inválida ou expirada",
        code: "SESSION_EXPIRED",
      });
    }
  }
);
