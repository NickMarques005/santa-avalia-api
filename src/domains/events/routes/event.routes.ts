import { Router } from "express";
import { eventCoreController } from "../controllers/eventCore.controller";
import { eventLifecycleController } from "../controllers/eventLifecycle.controller";
import { eventLiveController } from "../controllers/eventLive.controller";
import { eventSettingsController } from "../controllers/eventSettings.controller";
import { eventMembersController } from "../controllers/eventMembers.controller";
import { eventListingController } from "../controllers/eventListing.controller";
import { eventAvailableController } from "../controllers/eventAvailable.controller";
import { eventViewController } from "../controllers/eventView.controller";
import { eventMainTasksController } from "../controllers/eventMainTasks.controller";
import { eventGeneralController } from "../controllers/eventGeneral.controller";
import { eventFeaturedController } from "../controllers/eventFeatured.controller";
import { eventCalendarController } from "../controllers/eventCalendar.controller";
import { savedEventController } from "../controllers/savedEvent.controller";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";
import { requireOrganizer } from "@middlewares/requireOrganizer.middleware";
import { requireOrganizerOrAdmin } from "@middlewares/requireOrganizerOrAdmin.middleware";
import { requireEventNotArchived } from "@middlewares/requireEventNotArchived.middleware";
import { requireEventNotFinished } from "@middlewares/requireEventPhase.middleware";
import { requireEventMember } from "@middlewares/requireEventMember.middleware";
import { checkRoleMiddleware } from "@middlewares/checkRole.middleware";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { eventInvitationSubRouter } from "@domains/event-invitations/routes/eventInvitation.routes";
import projectEventRouter from "@domains/projects/routes/project.event.routes";
import disciplineEventRouter from "@domains/discipline/routes/discipline.event.routes";
import formEventRouter from "@domains/forms/routes/form.event.routes";
import formAssignmentEventRouter from "@domains/formAssignments/routes/formAssignment.event.routes";
import eventSessionEventRouter from "@domains/eventSessions/routes/eventSession.event.routes";
import evaluationEventRouter from "@domains/evaluations/routes/evaluationEvent.routes";
import openAssignmentRouter from "@domains/evaluations/routes/openAssignment.routes";
import { eventExternalInviteRouter } from "@domains/externalEvaluators/routes/externalInvite.routes";
import { eventResultsRouter } from "@domains/evaluations/routes/consolidation.routes";
import eventActivityEventRouter from "@domains/activities/routes/eventActivity.event.routes";
import { eventActivityController } from "@domains/activities/controllers/eventActivity.controller";
import { eventResourceOverviewController } from "../controllers/eventResourceOverview.controller";

const eventRouter = Router();

eventRouter.use(isAuthenticatedMiddleware);
eventRouter.use(requireActiveAccountMiddleware);
eventRouter.use(apiRateLimitMiddleware);

// Criar evento
// Criar (e duplicar) evento é só de gerente/admin — mesmo CREATE_EVENT do front.
eventRouter.post("/", checkRoleMiddleware(["gerente", "administrador"]), eventCoreController.createEvent);

// Listar todos os eventos (com scopes e filtros)
eventRouter.get("/", eventListingController.retrieveAllEvents);

// Eventos do usuário autenticado — deve vir antes de /:id
eventRouter.get("/me", eventListingController.retrieveUserEvents);

// Eventos recentes do usuário autenticado — deve vir antes de /:id
eventRouter.get("/me/recent", eventListingController.retrieveUserRecentEvents);

// Eventos em andamento do usuário (widget global de "ao vivo") — deve vir antes de /:id
eventRouter.get("/me/live", eventListingController.retrieveUserLiveEvents);

// Eventos do usuário no range de datas para o calendário — deve vir antes de /:id
eventRouter.get("/me/calendar", eventCalendarController.retrieveUserEventsCalendar);

// Eventos do usuário sem startDate (aguardando data) — deve vir antes de /:id
eventRouter.get("/me/awaiting-date", eventCalendarController.retrieveUserEventsAwaitingDate);

// Eventos onde o usuário pode adicionar/convidar outro usuário — deve vir antes de /:id
eventRouter.get("/me/addable", eventListingController.retrieveAddableEvents);

// Eventos em destaque — deve vir antes de /:id
eventRouter.get("/featured", eventFeaturedController.retrieveFeaturedEvents);

// Highlights globais de eventos (in_progress e startingSoon) — deve vir antes de /available e /:id
eventRouter.get("/available/highlights", eventAvailableController.retrieveAvailableEventsHighlights);

// Todos os eventos disponíveis para usuários autenticados no app com filtros, busca e paginação — deve vir antes de /:id
eventRouter.get("/available", eventAvailableController.retrieveAvailableEvents);

// Eventos salvos pelo usuário autenticado — deve vir antes de /:id
eventRouter.get("/saved", savedEventController.listSavedEvents);

// Obter evento por id
eventRouter.get("/:id", loadEvent, eventCoreController.retrieveEventById);

// Visão do evento (com recursos compactos) para a página de visualização
eventRouter.get("/:id/view", loadEvent, eventViewController.retrieveEventView);

// "Ver todos" de um recurso do resumo da visão (disciplinas | formulários | avaliações | relatórios), paginado.
// Mesma régua de acesso do /view: sem permissão a página sai vazia e `restricted`.
eventRouter.get("/:id/view/resources/:type", loadEvent, eventViewController.retrieveEventViewResources);

// Progresso do evento (EventMainTask — checklist fixo de 9 chaves, sempre calculado ao vivo)
eventRouter.get("/:id/progress", loadEvent, requireEventMember, eventMainTasksController.retrieveEventProgress);

// Aba "Geral" da edição: contagens/variação dos recursos, distribuição de projetos (+ cobertura de avaliadores)
// e resumo de tarefas pendentes — num fetch só, calculado na leitura.
eventRouter.get("/:id/general", loadEvent, requireEventMember, eventGeneralController.retrieveEventGeneral);

// Atualizar informacoes basicas do evento — Básico + Período + Local (apenas com permissao canEditEvent, evento não arquivado)
eventRouter.patch("/:id/info", loadEvent, requireEventPermission("canEditEvent"), requireEventNotArchived, eventCoreController.updateEventInfo);

// Mantido por compatibilidade — mesmo handler de /:id/info (path anterior ao contrato RDN 1.1)
eventRouter.patch("/:id", loadEvent, requireEventPermission("canEditEvent"), requireEventNotArchived, eventCoreController.updateEventInfo);

// Atualizar configuracoes do evento (deep merge, apenas com permissao canManageSettings, evento não arquivado)
eventRouter.patch("/:id/settings", loadEvent, requireEventPermission("canManageSettings"), requireEventNotArchived, eventSettingsController.updateEventSettings);

// Toggle de destaque do evento (apenas administrador)
eventRouter.patch("/:id/featured", loadEvent, checkRoleMiddleware(["administrador"]), eventFeaturedController.toggleEventFeatured);

// (O PUT /:id legado foi removido na Fase 1.E: aceitava `status`/`isPublished`/`period` crus sem checar
// permissão nem evento arquivado, contornando publish/unpublish. Nenhum caller do front o usava —
// edição de info é sempre PATCH /:id/info; publicação, POST /:id/publish.)

// Arquivar / desarquivar evento (reversível, apenas com permissao canEditEvent)
eventRouter.patch("/:id/archive", loadEvent, requireEventPermission("canEditEvent"), eventLifecycleController.archiveEvent);
eventRouter.patch("/:id/unarchive", loadEvent, requireEventPermission("canEditEvent"), eventLifecycleController.unarchiveEvent);

// Publicar / despublicar evento (RDN 3.5, Fase 6a) — canPublish para o fluxo normal;
// override de emergência é ação de risco elevado, organizer/admin.
// Prontidão de publicação (blockers/warnings) — qualquer membro vê o que falta; é a mesma checagem que o publish reexecuta.
eventRouter.get("/:id/publish-readiness", loadEvent, requireEventMember, eventLifecycleController.retrievePublishReadiness);
eventRouter.post("/:id/publish", loadEvent, requireEventPermission("canPublish"), requireEventNotArchived, eventLifecycleController.publishEvent);
eventRouter.post("/:id/unpublish", loadEvent, requireEventPermission("canPublish"), eventLifecycleController.unpublishEvent);
eventRouter.post("/:id/unpublish/emergency-override", loadEvent, requireOrganizerOrAdmin, eventLifecycleController.emergencyUnpublishEvent);

// Ciclo de vida agendado (Fase 2). O início/fim automáticos vêm do agendador; estas são as ações MANUAIS do
// organizador (mesmo EventTransitionService do job). `lifecycle` (leitura) mostra horários reais, pendências e
// o que dá pra fazer agora — base dos botões da Fase 3.
eventRouter.get("/:id/lifecycle", loadEvent, requireEventMember, eventLifecycleController.retrieveLifecycle);
eventRouter.post("/:id/start", loadEvent, requireEventPermission("canPublish"), requireEventNotArchived, eventLifecycleController.startEvent);
eventRouter.get("/:id/close-preview", loadEvent, requireEventPermission("canPublish"), eventLifecycleController.retrieveClosePreview);
eventRouter.post("/:id/complete", loadEvent, requireEventPermission("canPublish"), requireEventNotArchived, eventLifecycleController.completeEvent);
eventRouter.post("/:id/extend", loadEvent, requireEventPermission("canPublish"), requireEventNotArchived, eventLifecycleController.extendEvent);
eventRouter.post("/:id/cancel", loadEvent, requireEventPermission("canPublish"), eventLifecycleController.cancelEvent);
eventRouter.post("/:id/reopen", loadEvent, requireEventPermission("canPublish"), requireEventNotArchived, eventLifecycleController.reopenEvent);
// Pós-evento (Fase 6): liberar/retirar os resultados do público. Retirar vale mesmo arquivado (é desfazer).
eventRouter.post("/:id/results/publish", loadEvent, requireEventPermission("canPublish"), requireEventNotArchived, eventLifecycleController.publishResults);
eventRouter.post("/:id/results/unpublish", loadEvent, requireEventPermission("canPublish"), eventLifecycleController.unpublishResults);

// Evento em andamento (Fase 3): casca do live num fetch só — evento, permissões do usuário, painel, presença, sessões.
eventRouter.get("/:id/live", loadEvent, requireEventMember, eventLiveController.retrieveLive);
eventRouter.get("/:id/live/evaluation-groups", loadEvent, requireEventMember, eventLiveController.retrieveEvaluationGroups);
eventRouter.get("/:id/live/evaluations", loadEvent, requireEventMember, eventLiveController.retrieveEvaluations);
eventRouter.get("/:id/live/projects", loadEvent, requireEventMember, eventLiveController.retrieveProjects);
eventRouter.get("/:id/live/projects/:projectId", loadEvent, requireEventMember, eventLiveController.retrieveProject);
eventRouter.get("/:id/live/projects/:projectId/sessions", loadEvent, requireEventMember, eventLiveController.retrieveProjectSessions);
eventRouter.get("/:id/live/active-evaluations", loadEvent, requireEventMember, eventLiveController.retrieveActiveEvaluations);
eventRouter.get("/:id/live/alerts", loadEvent, requireEventMember, eventLiveController.retrieveAlerts);

// Pós-evento: o que a página mostra além da casca do live.
eventRouter.get("/:id/post-event", loadEvent, requireEventMember, eventLiveController.retrievePostEvent);
eventRouter.get("/:id/post-event/projects", loadEvent, requireEventMember, eventLiveController.retrievePostEventProjects);

// Duplicar evento — clona info básica + settings + disciplinas, sem dados de execução
eventRouter.post("/:id/duplicate", checkRoleMiddleware(["gerente", "administrador"]), loadEvent, requireEventPermission("canEditEvent"), eventLifecycleController.duplicateEvent);

// Soft delete do evento (apenas organizer)
eventRouter.delete("/:id", loadEvent, requireOrganizer, eventLifecycleController.deleteEvent);

// Membros — listagem paginada (qualquer membro), adição direta (canManageMembers,
// só se settings.registration.allowDirectAdd) e remoção (canManageMembers ou organizer)
eventRouter.get("/:id/members", loadEvent, requireEventMember, eventMembersController.listMembers);
eventRouter.get(
  "/:id/members/engagement",
  loadEvent,
  requireEventMember,
  eventMembersController.getEngagement,
);
eventRouter.post(
  "/:id/members",
  loadEvent,
  requireEventPermission("canManageMembers"),
  requireEventNotArchived,
  requireEventNotFinished("adicionar membros"),
  eventMembersController.addMembers,
);
eventRouter.delete(
  "/:id/members/:memberId",
  loadEvent,
  requireEventPermission("canManageMembers"),
  requireEventNotArchived,
  requireEventNotFinished("remover membros"),
  eventMembersController.removeMember,
);

// Organizadores — só organizer (não estende a canManageMembers; promover exige role global gerente/administrador)
eventRouter.post(
  "/:id/organizers",
  loadEvent,
  requireOrganizer,
  requireEventNotArchived,
  eventMembersController.setOrganizer,
);
eventRouter.delete(
  "/:id/organizers/:memberId",
  loadEvent,
  requireOrganizer,
  requireEventNotArchived,
  eventMembersController.removeOrganizer,
);

// Sair do evento — sempre permitido, mesmo arquivado (escape hatch, não é "gestão")
eventRouter.delete("/:id/leave", loadEvent, eventMembersController.leaveEvent);

// Salvar / remover evento salvo — qualquer evento visível, independente de
// papel (checagem de visibilidade fica no service, não em middleware de
// permissão) e mesmo arquivado (RDN — Salvar Evento §5).
eventRouter.post("/:id/save", loadEvent, savedEventController.saveEvent);
eventRouter.delete("/:id/save", loadEvent, savedEventController.unsaveEvent);

// Convites e solicitações de entrada (EventInvitation)
eventRouter.use("/:id/invitations", eventInvitationSubRouter);

// Sub-rotas para projetos, disciplinas e agendamentos
eventRouter.use("/:eventId/projects", projectEventRouter);
eventRouter.use("/:eventId/disciplines", disciplineEventRouter);
eventRouter.use("/:eventId/forms", formEventRouter);
eventRouter.use("/:eventId/form-assignments", formAssignmentEventRouter);
eventRouter.use("/:eventId/sessions", eventSessionEventRouter);
// Avaliações (Tarefa 4, Fase A) — só a visão de GESTÃO de 1 evento (lista
// todas as evaluations dele). Ações individuais vivem em /evaluations (flat,
// ver routesRegistry.ts) — mesma decisão de arquitetura do domínio `tasks`.
eventRouter.use("/:eventId/evaluations", evaluationEventRouter);
// Vínculos abertos: o próprio avaliador (canGrade) lista e cria a sua avaliação.
eventRouter.use("/:eventId/open-assignments", openAssignmentRouter);
// Convites de avaliador externo (magic link).
eventRouter.use("/:eventId/external-invites", eventExternalInviteRouter);
// Resultado consolidado do evento (ranking) — Fase 4b, só leitura para a gestão de avaliações.
eventRouter.use("/:eventId/results", eventResultsRouter);

// Feed de EventActivity do evento (paginado, com filtros) + estatísticas
eventRouter.use("/:eventId/activities", eventActivityEventRouter);

// Linha do tempo de atividade de recursos (gráfico) — path fixo, fora de /activities
eventRouter.get(
  "/:id/resource-activity",
  loadEvent,
  requireEventMember,
  eventActivityController.getResourceActivityTimeline,
);

// Visão Geral de recursos (projetos/disciplinas/forms e, para quem os gere,
// avaliações/relatórios) — listagem unificada paginada + resumo
// (stats/composição/vínculos incompletos/em atenção). Paths fixos, mesmo
// padrão de /resource-activity acima — precisam vir antes das sub-rotas de
// escrita por recurso (/projects, /forms, /disciplines) não colidirem, mas
// como o segmento é "resources" (não usado por nenhuma delas), a ordem aqui
// não importa de fato.
eventRouter.get(
  "/:id/resources",
  loadEvent,
  requireEventMember,
  eventResourceOverviewController.listResources,
);
eventRouter.get(
  "/:id/resources/overview",
  loadEvent,
  requireEventMember,
  eventResourceOverviewController.getOverviewSummary,
);

export default eventRouter;
