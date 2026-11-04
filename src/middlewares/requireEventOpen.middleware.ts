import { Request, Response, NextFunction } from "express";
import { isEventClosedStatus } from "@domains/projects/helpers/projectStatus.helper";
import { ConflictError } from "@utils/errors";
import { handleError } from "@utils/handlers/response/responseHandler";

/**
 * Barra alterações nos recursos (projetos, formulários, disciplinas) de um evento encerrado ou cancelado: depois
 * do fim só relatórios fazem sentido, e mexer nos recursos mudaria o que foi avaliado.
 * Deve ser usado após loadEvent, que carrega `req.event`.
 */
export const requireEventOpen = (req: Request, res: Response, next: NextFunction): void => {
  if (!req.event) {
    handleError({ res, status: 500, error: "Evento não carregado. Use loadEvent antes deste middleware." });
    return;
  }

  if (isEventClosedStatus(req.event.status)) {
    const reason = req.event.status === "cancelled" ? "cancelado" : "encerrado";
    next(new ConflictError(`O evento foi ${reason} — não é possível alterar projetos, formulários ou disciplinas.`, "EVENT_CLOSED"));
    return;
  }

  next();
};
