import { Request, Response, NextFunction } from "express";
import { EventPermissionKey } from "@app-types/features/event/event.permissions.types";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";
import { handleError } from "@utils/handlers/response/responseHandler";

/**
 * Factory de middleware que verifica permissão no evento carregado por loadEvent.
 * Organizer passa em qualquer permissão automaticamente. Com mais de uma permissão, basta ter uma delas.
 * Deve ser usado após authenticateUser e loadEvent na cadeia de middlewares.
 */
export const requireEventPermission = (...permissions: EventPermissionKey[]) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.event) {
      handleError({ res, status: 500, error: "Evento não carregado. Use loadEvent antes deste middleware." });
      return;
    }
    if (!req.user) {
      handleError({ res, status: 401, error: "Não autenticado." });
      return;
    }

    const allowed = permissions.some((permission) =>
      checkEventPermission(req.event!, req.user!.uid, permission),
    );
    if (!allowed) {
      handleError({
        res,
        status: 403,
        error: "Sem permissão para esta ação no evento.",
        code: "INSUFFICIENT_EVENT_PERMISSION",
      });
      return;
    }

    next();
  };
};
