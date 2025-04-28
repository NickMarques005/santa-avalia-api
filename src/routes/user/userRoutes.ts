import express from "express";
import { isAuthenticatedMiddleware } from "../../middlewares/authenticateUser";
import { getAuthenticatedUserController } from "../../controllers/userController";

const userRouter = express.Router();

// Rota para Buscar Dados do Usuário
userRouter.get("/profile", isAuthenticatedMiddleware, getAuthenticatedUserController);

export default userRouter;