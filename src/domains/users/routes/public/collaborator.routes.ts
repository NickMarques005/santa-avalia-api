import express from "express";
import { collaboratorController } from "@domains/users/controllers/collaborator.controller";
import { optionalAuthMiddleware } from "@middlewares/optionalAuth.middleware";

const collaboratorRouter = express.Router();

/**
 * GET /api/user/collaborators
 */
collaboratorRouter.get("/", optionalAuthMiddleware, collaboratorController.listCollaborators);

/**
 * GET /api/user/collaborators/suggested
 */
collaboratorRouter.get("/suggested", optionalAuthMiddleware, collaboratorController.getSuggestedCollaborators);

/**
 * GET /api/user/collaborators/recent — quem entrou há pouco em eventos públicos (lista pública, máx. 30)
 */
collaboratorRouter.get("/recent", optionalAuthMiddleware, collaboratorController.getRecentCollaborators);

export default collaboratorRouter;