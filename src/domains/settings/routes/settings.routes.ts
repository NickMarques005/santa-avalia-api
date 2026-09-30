import { Router } from "express";

import { settingsSessionRoutes } from "@domains/sessions/routes/settings";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import {
  settingsAccountRoutes,
  settingsPasswordRoutes,
  settingsProfileRoutes,
} from "@domains/users/routes/settings";
import { settingsProvidersRoutes } from "@domains/auth/routes/settings";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import formGlobalSettingsRoutes from "@domains/formGlobalSettings/routes/formGlobalSettings.routes";
import notificationPreferenceRoutes from "@domains/notificationPreferences/routes/notificationPreference.routes";

const router = Router();

// Aplica autenticação para todas as rotas de settings
router.use(isAuthenticatedMiddleware);
router.use(requireActiveAccountMiddleware);
router.use(apiRateLimitMiddleware);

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
// Rota de Configurações Globais do Form Builder: /api/settings/form-builder
router.use("/form-builder", formGlobalSettingsRoutes);
// Rota de Preferências de Notificação (matriz categoria × canal): /api/settings/notifications
router.use("/notifications", notificationPreferenceRoutes);

export default router;
