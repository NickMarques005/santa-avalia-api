import { Router } from "express";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import { checkRoleMiddleware } from "@middlewares/checkRole.middleware";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import adminUserManagementRouter from "./adminUserManagement.routes";
import adminUserBinRouter from "./adminUserBin.routes";
import adminEventManagementRouter from "./adminEventManagement.routes";
import adminEventBinRouter from "./adminEventBin.routes";
import adminRequestRouter from "@domains/requests/routes/adminRequest.routes";
import { presentationController } from "@domains/presentations/controllers/presentation.controller";
import { appActivityController } from "@domains/activities/controllers/appActivity.controller";
import { reportController } from "@domains/reports/controllers/report.controller";

const adminRouter = Router();

adminRouter.use(isAuthenticatedMiddleware);
adminRouter.use(requireActiveAccountMiddleware);
adminRouter.use(checkRoleMiddleware(["administrador"]));
adminRouter.use(apiRateLimitMiddleware);

// /admin/users/bin — lixeira (deve ser montado antes de /users para não conflitar com /:id)
adminRouter.use("/users/bin", adminUserBinRouter);

// /admin/users — gerenciamento de usuários (CRUD)
adminRouter.use("/users", adminUserManagementRouter);

// /admin/events/bin — lixeira (deve ser montado antes de /events para não conflitar com /:id)
adminRouter.use("/events/bin", adminEventBinRouter);

// /admin/events — gerenciamento administrativo de eventos (RDN gerenciamento de eventos)
adminRouter.use("/events", adminEventManagementRouter);

// /admin/requests — solicitações
adminRouter.use("/requests", adminRequestRouter);

// /admin/presentations — listagem de todas as apresentações (admin only)
adminRouter.get("/presentations", presentationController.listAllPresentations);

// /admin/activities/announcements — publica AppActivity (broadcast, visível em GET /activities/mine)
adminRouter.post("/activities/announcements", appActivityController.createAnnouncement);

// /admin/reports/stats — estatísticas de uso de Relatórios (RDN Relatórios §14)
adminRouter.get("/reports/stats", reportController.adminStats);

export default adminRouter;
