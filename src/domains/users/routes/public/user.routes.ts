import express from "express";
import { isAuthenticatedMiddleware } from "../../../../middlewares/authenticateUser.middleware";
import { userController } from "../../controllers/user.controller";
import collaboratorRouter from "./collaborator.routes";
import profileRouter from "./profile.routes";

const userRouter = express.Router();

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

userRouter.use("/profile", profileRouter);

// Sub Rota de Usuários Colaboradores
userRouter.use("/collaborators", collaboratorRouter);

export default userRouter;
