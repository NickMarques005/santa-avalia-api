import { Router } from "express";
import { userRequestController } from "../controllers/userRequest.controller";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";

const userRequestRouter = Router();

userRequestRouter.use(isAuthenticatedMiddleware);

// POST   /requests/role-change       — criar solicitação de troca de cargo
userRequestRouter.post("/role-change", userRequestController.createRoleChangeRequest);

// POST   /requests/account-validation — reenviar solicitação de validação de conta
userRequestRouter.post("/account-validation", userRequestController.requestAccountValidation);

// GET    /requests/my                 — listar minhas solicitações
userRequestRouter.get("/my", userRequestController.listMyRequests);

export default userRequestRouter;
