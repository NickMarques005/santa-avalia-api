import { Router } from "express";
import authRoutes from "./auth/authRoutes";
import userRoutes from "./user/userRoutes";

const router = Router();

router.use("/auth", authRoutes);    // Rotas de autenticação
router.use("/user", userRoutes);    // Rotas do usuário

export default router;