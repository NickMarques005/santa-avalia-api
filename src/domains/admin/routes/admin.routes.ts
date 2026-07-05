import { Router } from "express";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { checkRoleMiddleware } from "@middlewares/checkRole.middleware";
import adminUserManagementRouter from "./adminUserManagement.routes";
import adminUserBinRouter from "./adminUserBin.routes";
import adminRequestRouter from "@domains/requests/routes/adminRequest.routes";
import { presentationController } from "@domains/presentations/controllers/presentation.controller";

const adminRouter = Router();

adminRouter.use(isAuthenticatedMiddleware);
adminRouter.use(checkRoleMiddleware(["administrador"]));

// /admin/users/bin — lixeira (deve ser montado antes de /users para não conflitar com /:id)
adminRouter.use("/users/bin", adminUserBinRouter);

// /admin/users — gerenciamento de usuários (CRUD)
adminRouter.use("/users", adminUserManagementRouter);

// /admin/requests — solicitações
adminRouter.use("/requests", adminRequestRouter);

// /admin/presentations — listagem de todas as apresentações (admin only)
adminRouter.get("/presentations", presentationController.listAllPresentations);

export default adminRouter;
