import { Router } from "express";

// Autenticação e Configuração
import authRoutes from "@domains/auth/routes/auth.routes";
import settingsRoutes from "@domains/settings/routes/settings.routes";

// Admin

import adminRoutes from "@domains/admin/routes/admin.routes";

// Usuários
import userRoutes from "@domains/users/routes/public/user.routes";

// Funcionalidades de domínio
import evaluationRoutes from "@domains/evaluations/routes/evaluation.routes";
import eventRoutes from "@domains/events/routes/event.routes";
import formRoutes from "@domains/forms/routes/form.routes";
import storageRoutes from "@domains/storage/storage.routes";
import templateRoutes from "@domains/templates/template.routes";

// Convites de evento
import invitationRoutes from "@domains/event-invitations/routes/eventInvitation.routes";

// Solicitações (user-facing)
import userRequestRoutes from "@domains/requests/routes/userRequest.routes";

// Notificações
import notificationRoutes from "@domains/notifications/routes/notification.routes";

// Apresentações
import presentationRoutes from "@domains/presentations/routes/presentation.routes";

// Dev tools
import mailPreviewRoutes from "@domains/mail/mail-preview/routes/mailPreview.route";

// Exporta um array com objetos de rota
export const routesRegistry: {
  path: string;
  router: Router;
  label?: string;
}[] = [
  { path: "/auth", router: authRoutes, label: "Autenticação" },
  { path: "/admin", router: adminRoutes, label: "Administração" },
  { path: "/user", router: userRoutes, label: "Usuários públicos" },
  { path: "/requests", router: userRequestRoutes, label: "Solicitações" },
  { path: "/notifications", router: notificationRoutes, label: "Notificações" },
  { path: "/invitations", router: invitationRoutes, label: "Convites de evento" },
  { path: "/evaluations", router: evaluationRoutes, label: "Avaliações" },
  { path: "/events", router: eventRoutes, label: "Eventos" },
  { path: "/forms", router: formRoutes, label: "Formulários" },
  { path: "/templates", router: templateRoutes, label: "Templates" },
  { path: "/settings", router: settingsRoutes, label: "Configurações" },
  { path: "/storage", router: storageRoutes, label: "Armazenamento" },
  { path: "/mail/preview", router: mailPreviewRoutes, label: "Prévia de emails" },
  { path: "/presentations", router: presentationRoutes, label: "Apresentações" },
];