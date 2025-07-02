import { Router } from "express";
import userRoutes from "../domains/users/routes/user.routes";
import evaluationRoutes from "../domains/evaluations/routes/evaluation.routes";
import eventRoutes from "../domains/events/routes/event.routes";
import formRoutes from "../domains/forms/routes/form.routes";
import authRoutes from "../domains/auth/routes/auth.routes";
import mailPreviewRoutes from "./mail-preview/mailPreview.route";

const router = Router();

router.use("/auth", authRoutes);                    // Rotas de autenticação
router.use("/user", userRoutes);                    // Rotas do usuário
router.use("/evaluation", evaluationRoutes);        // Rotas de avaliações
router.use("/event", eventRoutes);                  // Rotas de eventos
router.use("/form", formRoutes);                    // Rotas de formulários
router.use("/mail/preview", mailPreviewRoutes);     // Rotas de teste para emails

export default router;