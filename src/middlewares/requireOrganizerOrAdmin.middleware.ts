import { Request, Response, NextFunction } from "express";
import { handleError } from "@utils/handlers/response/responseHandler";

/**
 * Ações de risco elevado (ex: override de emergência de despublicação) —
 * organizer do evento OU administrador global, nunca `canManageResources`
 * sozinho. Deve ser usado após authenticateUser e loadEvent.
 */
export const requireOrganizerOrAdmin = (req: Request, res: Response, next: NextFunction): void => {
  if (!req.event) {
    handleError({ res, status: 500, error: "Evento não carregado. Use loadEvent antes deste middleware." });
    return;
  }
  if (!req.user) {
    handleError({ res, status: 401, error: "Não autenticado." });
    return;
  }

  const isOrganizer = req.event.members?.some(
    (m) => m.uid === req.user!.uid && m.isOrganizer === true,
  );
  const isAdmin = req.user.role === "administrador";

  if (!isOrganizer && !isAdmin) {
    handleError({
      res,
      status: 403,
      error: "Ação exclusiva de organizador do evento ou administrador.",
      code: "NOT_ORGANIZER_OR_ADMIN",
    });
    return;
  }

  next();
};
