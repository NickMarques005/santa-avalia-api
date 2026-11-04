import { Router } from "express";
import { optionalAuthMiddleware } from "@middlewares/optionalAuth.middleware";
import { publicCacheMiddleware } from "@middlewares/publicCache.middleware";
import { rateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { publicProjectController } from "@domains/public/controllers/publicProject.controller";

/**
 * API pública de PROJETOS (`/api/public/projects`) — sem `isAuthenticatedMiddleware`.
 * A aba "Projetos" do evento mora em `/public/events/:slug/projects` (ver `event.public.routes.ts`).
 * `/ranking` vem ANTES de `/:slug`.
 */
const projectPublicRouter = Router();

projectPublicRouter.use(rateLimitMiddleware("public", "ip"));
projectPublicRouter.use(publicCacheMiddleware);
projectPublicRouter.use(optionalAuthMiddleware);

projectPublicRouter.get("/", publicProjectController.listProjects);
projectPublicRouter.get("/ranking", publicProjectController.getRanking);
projectPublicRouter.get("/:slug", publicProjectController.getProject);

export default projectPublicRouter;
