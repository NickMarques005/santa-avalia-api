import { Request, Response, NextFunction } from "express";
import { handleError } from "@utils/handlers/response/responseHandler";

/**
 * Bloqueia mutações em evento arquivado (view-only completo — RDN 1.2).
 * Não é checagem de permissão (403), é conflito de estado do recurso (409):
 * o usuário pode ter canEditEvent/canManageSettings e ainda assim ser barrado
 * aqui, até desarquivar. Deve vir após loadEvent na cadeia de middlewares.
 */
export const requireEventNotArchived = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  if (!req.event) {
    handleError({
      res,
      status: 500,
      error: "Evento não carregado. Use loadEvent antes deste middleware.",
    });
    return;
  }

  if ((req.event as any).isArchived) {
    handleError({
      res,
      status: 409,
      error: "Evento arquivado — desarquive para editar.",
      code: "EVENT_ARCHIVED",
    });
    return;
  }

  next();
};
