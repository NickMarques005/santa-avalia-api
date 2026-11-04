import { Request, Response, NextFunction } from "express";
import { isEventClosedStatus } from "@domains/projects/helpers/projectStatus.helper";
import { getProjectEditLockBlock } from "@domains/projects/helpers/projectEditLock.helper";
import { ConflictError } from "@utils/errors";
import { handleError } from "@utils/handlers/response/responseHandler";

type PhaseBlock = { code: string; reason: string };

const finishedReason = (status: string | null | undefined) =>
  status === "cancelled" ? "O evento foi cancelado" : "O evento foi encerrado";

/** Evento encerrado/concluído/cancelado: sem mais mudanças nesta área. */
export const getFinishedPhaseBlock = (status: string | null | undefined): PhaseBlock | null =>
  isEventClosedStatus(status) ? { code: "EVENT_CLOSED", reason: finishedReason(status) } : null;

/** Evento já iniciado (em andamento, encerrado, concluído ou cancelado): estrutura travada. */
export const getStartedPhaseBlock = (status: string | null | undefined): PhaseBlock | null =>
  status === "in_progress" ? { code: "EVENT_STARTED", reason: "O evento já começou" } : getFinishedPhaseBlock(status);

const buildPhaseGuard =
  (getBlock: (status: string | null | undefined) => PhaseBlock | null) =>
  (action: string) =>
  (req: Request, res: Response, next: NextFunction): void => {
    if (!req.event) {
      handleError({ res, status: 500, error: "Evento não carregado. Use loadEvent antes deste middleware." });
      return;
    }

    const block = getBlock(req.event.status);
    if (block) {
      next(new ConflictError(`${block.reason} — não é possível ${action}.`, block.code));
      return;
    }

    next();
  };

/**
 * Barra a ação quando o evento terminou (encerrado, concluído ou cancelado). Para mudanças que só fazem sentido
 * enquanto o evento ainda recebe avaliações. Deve vir após loadEvent. `action` completa "não é possível …".
 */
export const requireEventNotFinished = buildPhaseGuard(getFinishedPhaseBlock);

/**
 * Barra a ação desde o início do evento (em andamento, encerrado, concluído ou cancelado). Para mudanças
 * estruturais (vínculos de sessão etc.) que alterariam o que os avaliadores já estão fazendo. Após loadEvent.
 */
export const requireEventNotStarted = buildPhaseGuard(getStartedPhaseBlock);

/**
 * Barra a edição dos DADOS do projeto (nome, descrição, equipe, disciplinas) depois do prazo do evento
 * (`submissions.deadline`), a menos que `submissions.allowEditsAfterDeadline` esteja ligado. Após loadEvent.
 */
export const requireProjectEditsOpen = (action: string) => (req: Request, res: Response, next: NextFunction): void => {
  if (!req.event) {
    handleError({ res, status: 500, error: "Evento não carregado. Use loadEvent antes deste middleware." });
    return;
  }

  const block = getProjectEditLockBlock(req.event.settings);
  if (block) {
    next(new ConflictError(`${block.reason} — não é possível ${action}. Libere em Configurações do evento.`, block.code));
    return;
  }

  next();
};
