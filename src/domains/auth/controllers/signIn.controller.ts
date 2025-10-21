import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { BadRequestError } from "@utils/errors";
import { signInService } from "../services/signIn.service";
import { revokeSessionInternal } from "@domains/sessions/internal/revokeSession.internal.service";
import { BASE_COOKIE_OPTIONS } from "../constants/session.constant";

export const signInController = {
  checkAccountBeforeSignIn: asyncHandler(
    async (req: Request, res: Response) => {
      const { credentials } = req.body;
      await signInService.checkBeforeSignIn(
        credentials.email,
        credentials.role
      );

      return handleSuccess({
        res,
        message: "Conta checada com sucesso. Pode prosseguir com o login.",
      });
    }
  ),

  createSession: asyncHandler(async (req: Request, res: Response) => {
    const { idToken, sessionOnly } = req.body;

    if (!idToken || sessionOnly === undefined) {
      throw new BadRequestError(
        "Token de autenticação e parâmetro de sessão são obrigatórios."
      );
    }

    const ipAddress =
      req.headers["x-forwarded-for"]?.toString().split(",")[0] ||
      req.socket.remoteAddress ||
      "IP_DESCONHECIDO";

    const userAgent = req.headers["user-agent"] || "User-Agent Desconhecido";

    const sessionParams = await signInService.createSession(
      idToken,
      ipAddress,
      userAgent,
      sessionOnly
    );

    res.cookie("__session", sessionParams.sessionCookie, sessionParams.options);

    res.cookie("__sessionId", sessionParams.sessionId, sessionParams.options);

    return handleSuccess({
      res,
      status: 201,
      message: "Sessão criada com sucesso.",
    });
  }),

  signOut: asyncHandler(async (req: Request, res: Response) => {
    const currentSessionId = req.currentSession?.sessionId;

    if (currentSessionId) {
      try {
        await revokeSessionInternal(currentSessionId);
      } catch (e) {
        console.error("Erro ao revogar sessão no logout:", e);
      }
    }

    res.clearCookie("__session", BASE_COOKIE_OPTIONS);
    res.clearCookie("__sessionId", BASE_COOKIE_OPTIONS);

    return handleSuccess({
      res,
      message: "Logout realizado com sucesso.",
    });
  }),
};
