import { Router } from "express";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import { checkRoleMiddleware } from "@middlewares/checkRole.middleware";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import adminUserManagementRouter from "./adminUserManagement.routes";
import adminUserBinRouter from "./adminUserBin.routes";
import adminEventManagementRouter from "./adminEventManagement.routes";
import adminEventBinRouter from "./adminEventBin.routes";
import adminReportManagementRouter from "./adminReportManagement.routes";
import adminReportBinRouter from "./adminReportBin.routes";
import adminLogRouter from "./adminLog.routes";
import adminDashboardRouter from "./adminDashboard.routes";
import adminSystemRouter from "./adminSystem.routes";
import adminStorageRouter from "./adminStorage.routes";
import accessPolicyRouter from "@domains/accessPolicy/routes/accessPolicy.routes";
import { adminAuditMiddleware } from "@domains/logs/middlewares/adminAudit.middleware";
import adminRequestRouter from "@domains/requests/routes/adminRequest.routes";
import { presentationController } from "@domains/presentations/controllers/presentation.controller";
import { appActivityController } from "@domains/activities/controllers/appActivity.controller";

const adminRouter = Router();

adminRouter.use(isAuthenticatedMiddleware);
adminRouter.use(requireActiveAccountMiddleware);
adminRouter.use(checkRoleMiddleware(["administrador"]));
adminRouter.use(apiRateLimitMiddleware);
adminRouter.use(adminAuditMiddleware);

// /admin/users/bin — lixeira (deve ser montado antes de /users para não conflitar com /:id)
adminRouter.use("/users/bin", adminUserBinRouter);

// /admin/users — gerenciamento de usuários (CRUD)
adminRouter.use("/users", adminUserManagementRouter);

// /admin/events/bin — lixeira (deve ser montado antes de /events para não conflitar com /:id)
adminRouter.use("/events/bin", adminEventBinRouter);

// /admin/events — gerenciamento administrativo de eventos
adminRouter.use("/events", adminEventManagementRouter);

// /admin/requests — solicitações
adminRouter.use("/requests", adminRequestRouter);

// /admin/presentations — listagem de todas as apresentações (admin only)
adminRouter.get("/presentations", presentationController.listAllPresentations);

// /admin/activities/announcements — publica AppActivity (broadcast, visível em GET /activities/mine)
adminRouter.post("/activities/announcements", appActivityController.createAnnouncement);

// /admin/reports/bin — lixeira (deve ser montado antes de /reports para não conflitar com /:id)
adminRouter.use("/reports/bin", adminReportBinRouter);

// /admin/reports — gerenciamento administrativo de relatórios (lista, stats, lote, retry)
adminRouter.use("/reports", adminReportManagementRouter);

// /admin/logs — registros operacionais (erros, falhas de jobs, ações do admin)
adminRouter.use("/logs", adminLogRouter);

// /admin/dashboard — seções do Painel (somente leitura)
adminRouter.use("/dashboard", adminDashboardRouter);

// /admin/system — saúde do sistema
adminRouter.use("/system", adminSystemRouter);

// /admin/storage — armazenamento de arquivos (uso, navegação, órfãos, exclusão)
adminRouter.use("/storage", adminStorageRouter);

// /admin/access-policy — regras de acesso por e-mail institucional
adminRouter.use("/access-policy", accessPolicyRouter);

export default adminRouter;
