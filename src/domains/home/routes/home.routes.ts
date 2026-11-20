import { Router } from "express";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { homeController } from "../controllers/home.controller";

/** Home do app (`/api/home`) — tudo pessoal: o recorte é sempre o do usuário logado. */
const homeRouter = Router();

homeRouter.use(isAuthenticatedMiddleware);
homeRouter.use(requireActiveAccountMiddleware);
homeRouter.use(apiRateLimitMiddleware);

homeRouter.get("/summary", homeController.summary);

// Gestão (eventos com canManageEvaluations, somados) — o recorte de acesso é do service.
homeRouter.get("/insights/events", homeController.insightEvents);
homeRouter.get("/insights/recently-edited", homeController.recentlyEdited);
homeRouter.get("/insights/active-evaluations", homeController.activeEvaluations);
homeRouter.get("/insights/averages", homeController.eventAverages);
homeRouter.get("/insights/overview", homeController.overview);
homeRouter.get("/insights/submissions", homeController.submissions);

export default homeRouter;
