import express from "express";
import { isAuthenticatedMiddleware } from "../../../middlewares/authenticateUser.middleware";
import { userController } from "../controllers/user.controller";

const userRouter = express.Router();

/**
 * Rota para buscar os dados do usuário autenticado
 */
userRouter.get(
    "/me",
    isAuthenticatedMiddleware,
    userController.getAuthenticatedUser
);

export default userRouter;