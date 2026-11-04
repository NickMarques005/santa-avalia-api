import express from "express";
import { isAuthenticatedMiddleware } from "../../../../middlewares/authenticateUser.middleware";
import { userController } from "../../controllers/user.controller";
import { staticPopupsController } from "../../controllers/staticPopups.controller";
import { legalController } from "../../controllers/legal.controller";
import { apiRateLimitMiddleware } from "../../../../middlewares/rateLimit.middleware";
import collaboratorRouter from "./collaborator.routes";
import profileRouter from "./profile.routes";

const userRouter = express.Router();

userRouter.use(apiRateLimitMiddleware);

/**
 * Rota para buscar os dados do usuário autenticado
 */
userRouter.get(
  "/me",
  isAuthenticatedMiddleware,
  userController.getAuthenticatedUser
);

userRouter.get(
  "/check",
  isAuthenticatedMiddleware,
  userController.checkCurrentUserSession
);

// Rota para marcar o welcome popup como concluído
userRouter.patch(
  "/me/static-popups/welcome",
  isAuthenticatedMiddleware,
  staticPopupsController.completeWelcome
);

// Registra o aceite dos Termos de Uso e da Política de Privacidade (versão vigente)
userRouter.post("/me/legal/accept", isAuthenticatedMiddleware, legalController.accept);

userRouter.use("/profile", profileRouter);

// Sub Rota de Usuários Colaboradores
userRouter.use("/collaborators", collaboratorRouter);

export default userRouter;
