import { Request, Response, NextFunction } from "express";
import { handleError } from "../utils/handlers/response/responseHandler";

/**
 * Middleware para bloquear o acesso às rotas do app para contas que não
 * estejam com status "active" (ex.: awaiting_approval).
 * Deve ser usado após isAuthenticatedMiddleware.
 */
export const requireActiveAccountMiddleware = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  if (req.user?.status !== "active") {
    handleError({
      res,
      status: 403,
      error: "Sua conta está aguardando aprovação para acessar o sistema.",
      code: "AWAITING_APPROVAL",
    });
    return;
  }

  next();
};
