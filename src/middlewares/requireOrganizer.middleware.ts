import { Request, Response, NextFunction } from "express";
import { handleError } from "@utils/handlers/response/responseHandler";

/**
 * Atalho para acoes exclusivas de organizer (ex: promover outro organizer).
 * Verifica apenas se req.user é organizer do req.event carregado por loadEvent.
 * Deve ser usado após authenticateUser e loadEvent na cadeia de middlewares.
 */
export const requireOrganizer = (req: Request, res: Response, next: NextFunction): void => {
  if (!req.event) {
    handleError({ res, status: 500, error: "Evento não carregado. Use loadEvent antes deste middleware." });
    return;
  }
  if (!req.user) {
    handleError({ res, status: 401, error: "Não autenticado." });
    return;
  }

  const isOrganizer = req.event.members?.some(
    (m) => m.uid === req.user!.uid && m.isOrganizer === true
  );

  if (!isOrganizer) {
    handleError({
      res,
      status: 403,
      error: "Ação exclusiva de organizador do evento.",
      code: "NOT_ORGANIZER",
    });
    return;
  }

  next();
};
