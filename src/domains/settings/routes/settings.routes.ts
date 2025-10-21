import { Router } from "express";

import { settingsSessionRoutes } from "@domains/sessions/routes/settings";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import {
  settingsAccountRoutes,
  settingsPasswordRoutes,
  settingsProfileRoutes,
} from "@domains/users/routes/settings";
import { settingsProvidersRoutes } from "@domains/auth/routes/settings";

const router = Router();

// Aplica autenticação para todas as rotas de settings
router.use(isAuthenticatedMiddleware);

// Rota de Perfil: /api/settings/profile
router.use("/profile", settingsProfileRoutes);
// Rota de Conta: /api/settings/account
router.use("/account", settingsAccountRoutes);
// Rota de Senha: /api/settings/password
router.use("/password", settingsPasswordRoutes);
// Rota de Vinculação: /api/settings/providers
router.use("/providers", settingsProvidersRoutes);
// Rota de Sessões: /api/settings/sessions
router.use("/sessions", settingsSessionRoutes);

export default router;
