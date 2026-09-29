import { Router } from "express";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { myActivityController } from "../controllers/myActivity.controller";
import { activityLastSeenController } from "../controllers/activityLastSeen.controller";

/**
 * Rotas flat (`/activities/...`), mesmo padrão de `/tasks/...` — sem
 * `:eventId` de rota, já que "minhas atividades" cruza vários eventos.
 * Checagem de acesso por evento acontece na camada de service.
 */
const activityRouter = Router();

activityRouter.use(isAuthenticatedMiddleware);
activityRouter.use(requireActiveAccountMiddleware);
activityRouter.use(apiRateLimitMiddleware);

activityRouter.get("/mine", myActivityController.listFeed);
activityRouter.get("/mine/stats", myActivityController.getStats);
activityRouter.patch("/mine/:id/read", myActivityController.markRead);

activityRouter.get("/last-seen", activityLastSeenController.get);
activityRouter.post("/last-seen/mark-seen", activityLastSeenController.markSeen);
activityRouter.patch("/last-seen/mark-read", activityLastSeenController.markSingleRead);
activityRouter.post("/last-seen/mark-all-seen", activityLastSeenController.markAllSeen);
activityRouter.patch("/last-seen/toggle-unmarked", activityLastSeenController.toggleUnmarked);

export default activityRouter;
