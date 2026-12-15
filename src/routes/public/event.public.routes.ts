import { Router } from "express";
import { optionalAuthMiddleware } from "@middlewares/optionalAuth.middleware";
import { publicCacheMiddleware } from "@middlewares/publicCache.middleware";
import { rateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { publicEventController } from "@domains/public/controllers/publicEvent.controller";
import { publicProjectController } from "@domains/public/controllers/publicProject.controller";

/**
 * API pública de EVENTOS (`/api/public/events`) — sem `isAuthenticatedMiddleware`.
 * Fica fora de `/events` de propósito: aquele router exige login em tudo que casa com o prefixo.
 *
 * Ordem dos middlewares: limite por IP primeiro (barra abuso antes de qualquer trabalho), depois
 * os headers de cache e por fim o `optionalAuthMiddleware` (só identifica o logado, para que
 * eventos `internal` apareçam para ele; anônimo segue normalmente).
 *
 * As rotas estáticas (`/landing`, `/live`, `/options`) vêm ANTES de `/:slug`.
 */
const eventPublicRouter = Router();

eventPublicRouter.use(rateLimitMiddleware("public", "ip"));
eventPublicRouter.use(publicCacheMiddleware);
eventPublicRouter.use(optionalAuthMiddleware);

eventPublicRouter.get("/", publicEventController.listEvents);
eventPublicRouter.get("/landing", publicEventController.getLanding);
eventPublicRouter.get("/live", publicEventController.getLive);
eventPublicRouter.get("/options", publicEventController.listOptions);
eventPublicRouter.get("/:slug", publicEventController.getEvent);
eventPublicRouter.get("/:slug/disciplines", publicEventController.listDisciplines);
eventPublicRouter.get("/:slug/collaborators", publicEventController.listCollaborators);
eventPublicRouter.get("/:slug/projects", publicProjectController.listEventProjects);
eventPublicRouter.get("/:slug/awards", publicProjectController.listEventAwards);

export default eventPublicRouter;
