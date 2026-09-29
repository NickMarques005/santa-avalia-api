import { Request, Response, NextFunction } from "express";
import { handleError } from "@utils/handlers/response/responseHandler";

/**
 * Exige que o usuário autenticado seja membro (ou organizador) do evento
 * carregado por loadEvent. Usado em leituras que não têm uma permissão
 * granular própria (ex: listar membros/convites) — só "está no evento" já
 * basta. Deve vir após loadEvent na cadeia de middlewares.
 */
export const requireEventMember = (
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
  if (!req.user) {
    handleError({ res, status: 401, error: "Não autenticado." });
    return;
  }

  const isMember = req.event.members?.some((m) => m.uid === req.user!.uid);
  if (!isMember) {
    handleError({
      res,
      status: 403,
      error: "Acesso restrito a membros do evento.",
    });
    return;
  }

  next();
};
