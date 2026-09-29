import { Router } from "express";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import { checkRoleMiddleware } from "@middlewares/checkRole.middleware";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { presentationController } from "../controllers/presentation.controller";
import presentationProjectRouter from "./presentation-project.routes";

const presentationRouter = Router();

presentationRouter.use(isAuthenticatedMiddleware);
presentationRouter.use(requireActiveAccountMiddleware);
presentationRouter.use(apiRateLimitMiddleware);

// Criação: apenas gerente ou administrador
presentationRouter.post(
  "/",
  checkRoleMiddleware(["gerente", "administrador"]),
  presentationController.createPresentation,
);

// Minhas apresentações (onde sou criador ou participante)
presentationRouter.get("/me", presentationController.listMyPresentations);

// Detalhe (acesso verificado no service)
presentationRouter.get("/:id", presentationController.getPresentation);

// Atualização (verificado no service — criador ou canManage)
presentationRouter.patch("/:id", presentationController.updatePresentation);

// Lifecycle
presentationRouter.patch("/:id/start", presentationController.startPresentation);
presentationRouter.patch("/:id/finish", presentationController.finishPresentation);

// Remoção (verificado no service — apenas criador ou administrador)
presentationRouter.delete("/:id", presentationController.deletePresentation);

// Participantes
presentationRouter.post("/:id/participants", presentationController.addParticipant);
presentationRouter.delete("/:id/participants/:userId", presentationController.removeParticipant);

// Sub-rotas de projetos
presentationRouter.use("/:presentationId/projects", presentationProjectRouter);

export default presentationRouter;
