import { Router } from "express";
import { eventSessionController } from "../controllers/eventSession.controller";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";
import { requireEventNotFinished, requireEventNotStarted } from "@middlewares/requireEventPhase.middleware";

/** Mounted em /events/:eventId/sessions. */
const eventSessionEventRouter = Router({ mergeParams: true });

// Leitura: qualquer membro autenticado (mesmo padrão de formAssignments/schedule antigo).
eventSessionEventRouter.get("/", eventSessionController.listSessions);
eventSessionEventRouter.get("/:id", eventSessionController.getSessionById);

// Dados básicos (título, descrição, local) seguem editáveis com o evento em andamento; depois do fim, não.
eventSessionEventRouter.patch(
  "/:id",
  loadEvent,
  requireEventPermission("canManageSessions"),
  requireEventNotFinished("alterar as sessões"),
  eventSessionController.updateSession,
);

eventSessionEventRouter.post(
  "/:id/assign",
  loadEvent,
  requireEventPermission("canManageSessions"),
  // Em andamento: só vínculo de projeto despublicado (checado no service — inscrição tardia).
  requireEventNotFinished("alterar os vínculos das sessões"),
  eventSessionController.assignFormAssignments,
);

// Cola campos/designações de outra sessão (origem no body) nesta (destino em :id) — motor do copiar/colar e do sincronizar.
eventSessionEventRouter.post(
  "/:id/paste",
  loadEvent,
  requireEventPermission("canManageSessions"),
  requireEventNotStarted("copiar ou sincronizar sessões"),
  eventSessionController.pasteSession,
);

eventSessionEventRouter.delete(
  "/:id/assignments/:formAssignmentId",
  loadEvent,
  requireEventPermission("canManageSessions"),
  requireEventNotFinished("alterar os vínculos das sessões"),
  eventSessionController.removeAssignment,
);

// Delete direto de sessão só é permitido para órfãs (checado no service).
eventSessionEventRouter.delete(
  "/:id",
  loadEvent,
  requireEventPermission("canManageSessions"),
  requireEventNotStarted("remover sessões"),
  eventSessionController.deleteSession,
);

export default eventSessionEventRouter;
