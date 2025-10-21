import { Request, Response, NextFunction } from "express";
import { asyncHandler } from "../utils/handlers/async/asyncHandler";
import { findUserSessionBySessionId } from "@domains/sessions/repositories/session.repository";

export const identifyCurrentUserSessionMiddleware = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    const sessionId = req.cookies?.__sessionId;

    // Se não há sessionId, apenas continue (usuário pode ter sessão antiga ou não registrada)
    if (!sessionId || typeof sessionId !== "string") {
      req.currentSession = undefined;
      return next();
    }

    // Caso exista, tente recuperar e validar
    const session = await findUserSessionBySessionId(sessionId);

    // Se inválida, também apenas ignore (não bloqueia o fluxo, pois __session continua válido)
    if (!session || session.isRevoked || session.uid !== req.user?.uid) {
      req.currentSession = undefined;
      return next();
    }

    // Sessão válida — anexa ao request
    req.currentSession = session;
    next();
  }
);