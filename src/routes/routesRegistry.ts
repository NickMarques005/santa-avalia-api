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
import reportRoutes from "@domains/reports/routes/report.routes";
import reportPublicRoutes from "../routes/public/report.public.routes";
import eventPublicRoutes from "../routes/public/event.public.routes";
import projectPublicRoutes from "../routes/public/project.public.routes";
import searchPublicRoutes from "../routes/public/search.public.routes";
import evaluationPublicRoutes from "../routes/public/evaluation.public.routes";
import contactPublicRoutes from "../routes/public/contact.public.routes";
import searchRoutes from "@domains/search/routes/search.routes";
import homeRoutes from "@domains/home/routes/home.routes";

// Integrações com serviços externos
import googleFormsIntegrationRoutes from "@domains/integrations/routes/googleFormsIntegration.routes";

// Solicitações (user-facing)
import userRequestRoutes from "@domains/requests/routes/userRequest.routes";

// Notificações
import notificationRoutes from "@domains/notifications/routes/notification.routes";

// Apresentações
import presentationRoutes from "@domains/presentations/routes/presentation.routes";

// Tarefas
import taskRoutes from "@domains/tasks/routes/task.routes";

// Atividades
import activityRoutes from "@domains/activities/routes/activity.routes";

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
  // Flat de propósito (mesma decisão do domínio /tasks) — Evaluation é
  // cross-evento pro próprio avaliador; a visão de gestão de 1 evento
  // continua em /events/:eventId/evaluations (auth+role já vêm daqui, não
  // mais as antigas rotas sem guard nenhum).
  { path: "/evaluations", router: evaluationRoutes, label: "Avaliações" },
  { path: "/events", router: eventRoutes, label: "Eventos" },
  { path: "/forms", router: formRoutes, label: "Formulários" },
  { path: "/templates", router: templateRoutes, label: "Templates" },
  { path: "/integrations/google-forms", router: googleFormsIntegrationRoutes, label: "Integração Google Forms" },
  { path: "/settings", router: settingsRoutes, label: "Configurações" },
  { path: "/storage", router: storageRoutes, label: "Armazenamento" },
  { path: "/mail/preview", router: mailPreviewRoutes, label: "Prévia de emails" },
  { path: "/presentations", router: presentationRoutes, label: "Apresentações" },
  { path: "/tasks", router: taskRoutes, label: "Tarefas" },
  { path: "/activities", router: activityRoutes, label: "Atividades" },
  { path: "/search", router: searchRoutes, label: "Busca global (logado)" },
  { path: "/home", router: homeRoutes, label: "Home do usuário" },
  // Sem auth — magic link público (RDN Relatórios §10). TEM que vir ANTES de
  // "/reports": esse router aplica `isAuthenticatedMiddleware` em tudo que
  // casa com o prefixo, então montado depois ele devolveria 401 pra qualquer
  // visitante anônimo antes de chegar aqui.
  { path: "/reports/public", router: reportPublicRoutes, label: "Relatórios (link público)" },
  // Área pública (visitante sem login) — eventos e projetos por slug. Prefixo próprio porque
  // "/events" e "/projects" exigem auth em tudo que casa com o prefixo. Cada router aplica
  // rate limit por IP, cache HTTP e auth OPCIONAL (só para enxergar eventos `internal`).
  { path: "/public/events", router: eventPublicRoutes, label: "Eventos (área pública)" },
  { path: "/public/projects", router: projectPublicRoutes, label: "Projetos (área pública)" },
  { path: "/public/search", router: searchPublicRoutes, label: "Busca (área pública)" },
  { path: "/public/evaluations", router: evaluationPublicRoutes, label: "Avaliação externa (magic link)" },
  { path: "/public/contact", router: contactPublicRoutes, label: "Ajuda → Contato" },
  { path: "/reports", router: reportRoutes, label: "Relatórios" },
];