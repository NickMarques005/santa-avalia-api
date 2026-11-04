import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { singleSignOnService } from "../services/singleSignOn.service";
import { SSOSignInSchema, SSOSignUpSchema } from "../dtos/request/sso.dto";

export const singleSignOnController = {
  ssoSignUp: asyncHandler(async (req: Request, res: Response) => {
    const { credentials, idToken, userRole } = SSOSignUpSchema.parse(req.body);

    const ipAddress =
      req.headers["x-forwarded-for"]?.toString().split(",")[0] ||
      req.socket.remoteAddress ||
      "IP_DESCONHECIDO";

    const userAgent = req.headers["user-agent"] || "User-Agent Desconhecido";

    const sessionParams = await singleSignOnService.executeSignUp({
      credentials,
      idToken,
      userRole,
      ipAddress,
      userAgent,
      previousSessionId: req.cookies?.__sessionId,
    });

    res.cookie("__session", sessionParams.sessionCookie, sessionParams.options);
    res.cookie("__sessionId", sessionParams.sessionId, sessionParams.options);

    return handleSuccess({
      res,
      message: "Usuário autenticado com sucesso via SSO.",
    });
  }),

  ssoSignIn: asyncHandler(async (req: Request, res: Response) => {
    const { credentials, idToken, userRole } = SSOSignInSchema.parse(req.body);

    const ipAddress =
      req.headers["x-forwarded-for"]?.toString().split(",")[0] ||
      req.socket.remoteAddress ||
      "IP_DESCONHECIDO";

    const userAgent = req.headers["user-agent"] || "User-Agent Desconhecido";

    const sessionParams = await singleSignOnService.executeSignIn({
      credentials,
      idToken,
      userRole,
      ipAddress,
      userAgent,
      previousSessionId: req.cookies?.__sessionId,
    });

    res.cookie("__session", sessionParams.sessionCookie, sessionParams.options);
    res.cookie("__sessionId", sessionParams.sessionId, sessionParams.options);

    return handleSuccess({
      res,
      message: "Usuário autenticado com sucesso via SSO.",
    });
  }),
};
