import { Request, Response, NextFunction } from "express";
import { firebaseAuthService } from "../resources/firebase";
import { handleError } from "../utils/handlers/response/responseHandler";
import { asyncHandler } from "../utils/handlers/async/asyncHandler";
import { getUserRoleByUid } from "@domains/users/services/userRole.service";
import { BASE_COOKIE_OPTIONS } from "@domains/auth/constants/session.constant";
import { resolveLiveSession } from "@domains/sessions/internal/resolveLiveSession.internal.service";

const clearSessionCookies = (res: Response) => {
  res.clearCookie("__session", BASE_COOKIE_OPTIONS);
  res.clearCookie("__sessionId", BASE_COOKIE_OPTIONS);
};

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
          sessionCookie,
        );

      // Independentes → em paralelo. A sessão precisa estar viva no banco: é o que faz "encerrar sessão" derrubar o dispositivo.
      const [userInfo, session] = await Promise.all([
        getUserRoleByUid(decodedClaims.uid),
        resolveLiveSession(req.cookies?.__sessionId, decodedClaims.uid),
      ]);

      if (!session) {
        clearSessionCookies(res);
        return handleError({
          res,
          status: 401,
          error: "Sessão encerrada. Por favor, faça login novamente.",
          code: "SESSION_EXPIRED",
        });
      }

      if (!userInfo) {
        return handleError({
          res,
          status: 401,
          error: "Usuário não encontrado ou inativo.",
          code: "USER_NOT_FOUND",
        });
      }

      if (userInfo.status === "inactive") {
        try {
          await firebaseAuthService.sessionCookies.revokeRefreshTokens(decodedClaims.uid);
        } catch (revokeErr) {
          // Falha na revogação não impede o logout — cookie é limpo de qualquer forma
          console.error("Erro ao revogar tokens Firebase:", revokeErr);
        }
        clearSessionCookies(res);
        return handleError({
          res,
          status: 401,
          error: "Sua conta foi desativada. Você foi desconectado.",
          code: "ACCOUNT_INACTIVE",
        });
      }

      req.user = {
        uid: decodedClaims.uid,
        email: decodedClaims.email,
        role: userInfo.role,
        status: userInfo.status,
      };
      req.currentSession = session;

      next();
    } catch (err) {
      console.error("Erro na verificação da autenticação: ", err);

      const error = err as { code?: string; message?: string };

      clearSessionCookies(res);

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
  },
);
