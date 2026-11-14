import { Router } from "express";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { searchController } from "../controllers/search.controller";

/** Busca global do header (`/api/search`) — só para conta ativa; o recorte de acesso é do service. */
const searchRouter = Router();

searchRouter.use(isAuthenticatedMiddleware);
searchRouter.use(requireActiveAccountMiddleware);
searchRouter.use(apiRateLimitMiddleware);

searchRouter.get("/", searchController.search);

export default searchRouter;
