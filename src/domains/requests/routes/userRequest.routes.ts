import { Router } from "express";
import { userRequestController } from "../controllers/userRequest.controller";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";

const userRequestRouter = Router();

userRequestRouter.use(isAuthenticatedMiddleware);

// POST /requests/role-change              — solicitar troca de cargo
userRequestRouter.post(
  "/role-change",
  userRequestController.createRoleChangeRequest,
);

// POST /requests/account-validation       — solicitar validação de conta
userRequestRouter.post(
  "/account-validation",
  userRequestController.requestAccountValidation,
);

// POST /requests/event-access             — solicitar acesso a evento
userRequestRouter.post(
  "/event-access",
  userRequestController.createEventAccessRequest,
);

// POST /requests/project-evaluation       — solicitar avaliação de projeto
userRequestRouter.post(
  "/project-evaluation",
  userRequestController.createProjectEvaluationRequest,
);

// GET  /requests/my                       — listar minhas solicitações
userRequestRouter.get("/my", userRequestController.listMyRequests);

// GET  /requests/my/pending-count         — contagem de solicitações pendentes do usuário
userRequestRouter.get("/my/pending-count", userRequestController.getMyPendingCount);

// GET  /requests/:id                      — buscar solicitação específica (somente do próprio usuário)
userRequestRouter.get("/:id", userRequestController.getRequestById);

export default userRequestRouter;
