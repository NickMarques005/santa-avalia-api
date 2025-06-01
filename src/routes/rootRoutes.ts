import { Router } from "express";
import authRoutes from "./auth/authRoutes";
import userRoutes from "./user/userRoutes";
import evaluationRoutes from "./app/evaluation/evaluationRoutes";
import eventRoutes from "./app/event/eventRoutes";
import formRoutes from "./app/form/formRoutes";

const router = Router();

router.use("/auth", authRoutes);                // Rotas de autenticação
router.use("/user", userRoutes);                // Rotas do usuário
router.use("/evaluation", evaluationRoutes);    // Rotas de avaliações
router.use("/event", eventRoutes);              // Rotas de eventos
router.use("/form", formRoutes);                // Rotas de formulários

export default router;