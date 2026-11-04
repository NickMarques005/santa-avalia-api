import { Router } from "express";
import { optionalAuthMiddleware } from "@middlewares/optionalAuth.middleware";
import { publicCacheMiddleware } from "@middlewares/publicCache.middleware";
import { rateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { publicSearchController } from "@domains/public/controllers/publicSearch.controller";

/** Busca da área pública (`/api/public/search`) — mesma pilha de middlewares dos demais routers públicos. */
const searchPublicRouter = Router();

searchPublicRouter.use(rateLimitMiddleware("public", "ip"));
searchPublicRouter.use(publicCacheMiddleware);
searchPublicRouter.use(optionalAuthMiddleware);

searchPublicRouter.get("/", publicSearchController.search);

export default searchPublicRouter;
