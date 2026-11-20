import { Router } from "express";
import { reportController } from "../controllers/report.controller";
import reportScheduleRouter from "./reportSchedule.routes";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";

/**
 * Rotas flat (`/reports/...`), mesma decisão arquitetural de `/evaluations`
 * e `/tasks`: relatório é escopado por `filters.eventId`/`projectId`/
 * `evaluationId` no body/params, não por `:eventId` de rota — toda
 * autorização de evento acontece na camada de service
 * (`generateReportService`/`reportStatus.service.ts`, RDN §5.1).
 */
const reportRouter = Router();

reportRouter.use(isAuthenticatedMiddleware);
reportRouter.use(requireActiveAccountMiddleware);
reportRouter.use(apiRateLimitMiddleware);

reportRouter.use("/schedules", reportScheduleRouter);

reportRouter.post("/generate", reportController.generate);
reportRouter.get("/", reportController.list);
reportRouter.get("/counts", reportController.counts);
reportRouter.get("/catalog", reportController.catalog);
reportRouter.get("/:reportId/status", reportController.getStatus);
reportRouter.get("/:reportId/preview", reportController.getPreview);
reportRouter.get("/:reportId/download", reportController.download);
reportRouter.delete("/:reportId", reportController.remove);
reportRouter.get("/:reportId/share", reportController.listShares);
reportRouter.post("/:reportId/share", reportController.createShare);
reportRouter.delete("/:reportId/share/:shareId", reportController.revokeShare);

export default reportRouter;
