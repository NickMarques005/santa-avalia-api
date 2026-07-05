import { Router } from "express";
import { eventController } from "../controllers/event.controller";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";
import { requireOrganizer } from "@middlewares/requireOrganizer.middleware";
import { checkRoleMiddleware } from "@middlewares/checkRole.middleware";
import { eventInvitationSubRouter } from "@domains/event-invitations/routes/eventInvitation.routes";
import { eventInvitationController } from "@domains/event-invitations/controllers/eventInvitation.controller";
import projectEventRouter from "@domains/projects/routes/project.event.routes";
import disciplineEventRouter from "@domains/discipline/routes/discipline.event.routes";
import eventScheduleRouter from "./eventSchedule.routes";

const eventRouter = Router();

eventRouter.use(isAuthenticatedMiddleware);

// Criar evento
eventRouter.post("/", eventController.createEvent);

// Listar todos os eventos (com scopes e filtros)
eventRouter.get("/", eventController.retrieveAllEvents);

// Eventos do usuário autenticado — deve vir antes de /:id
eventRouter.get("/me", eventController.retrieveUserEvents);

// Eventos recentes do usuário autenticado — deve vir antes de /:id
eventRouter.get("/me/recent", eventController.retrieveUserRecentEvents);

// Eventos do usuário no range de datas para o calendário — deve vir antes de /:id
eventRouter.get("/me/calendar", eventController.retrieveUserEventsCalendar);

// Eventos do usuário sem startDate (aguardando data) — deve vir antes de /:id
eventRouter.get("/me/awaiting-date", eventController.retrieveUserEventsAwaitingDate);

// Obter evento por slug — deve vir antes de /:id para evitar conflito de rota
eventRouter.get("/slug/:slug", eventController.retrieveEventBySlug);

// Eventos em destaque — deve vir antes de /:id
eventRouter.get("/featured", eventController.retrieveFeaturedEvents);

// Highlights globais de eventos (in_progress e startingSoon) — deve vir antes de /available e /:id
eventRouter.get("/available/highlights", eventController.retrieveAvailableEventsHighlights);

// Todos os eventos disponíveis para usuários autenticados no app com filtros, busca e paginação — deve vir antes de /:id
eventRouter.get("/available", eventController.retrieveAvailableEvents);

// Visão pública do evento por slug com recursos compactos — deve vir antes de /:id
eventRouter.get("/view/:slug", eventController.retrieveEventView);

// Obter evento por id
eventRouter.get("/:id", loadEvent, eventController.retrieveEventById);

// Atualizar informacoes basicas do evento (apenas com permissao canEditEvent)
eventRouter.patch("/:id", loadEvent, requireEventPermission("canEditEvent"), eventController.updateEventInfo);

// Atualizar configuracoes do evento (deep merge, apenas com permissao canManageSettings)
eventRouter.patch("/:id/settings", loadEvent, requireEventPermission("canManageSettings"), eventController.updateEventSettings);

// Toggle de destaque do evento (apenas administrador)
eventRouter.patch("/:id/featured", loadEvent, checkRoleMiddleware(["administrador"]), eventController.toggleEventFeatured);

// PUT mantido para compatibilidade — sem validacao de permissao granular por enquanto
eventRouter.put("/:id", eventController.updateEvent);

// Soft delete do evento (apenas organizer)
eventRouter.delete("/:id", loadEvent, requireOrganizer, eventController.deleteEvent);

// Membros
eventRouter.get("/:id/members", loadEvent, eventController.listMembers);
eventRouter.delete("/:id/members/:userId", loadEvent, requireOrganizer, eventController.removeMember);

// Organizadores
eventRouter.post("/:id/organizers/:userId", loadEvent, requireOrganizer, eventController.setOrganizer);
eventRouter.delete("/:id/organizers/:userId", loadEvent, requireOrganizer, eventController.removeOrganizer);

// Sair do evento
eventRouter.delete("/:id/leave", loadEvent, eventController.leaveEvent);

// Convites (POST /:id/members/invite) e solicitação de entrada (POST /:id/join)
eventRouter.use("/:id/members", eventInvitationSubRouter);
eventRouter.post("/:id/join", loadEvent, eventInvitationController.requestJoin);

// Sub-rotas para projetos, disciplinas e agendamentos
eventRouter.use("/:eventId/projects", projectEventRouter);
eventRouter.use("/:eventId/disciplines", disciplineEventRouter);
eventRouter.use("/:eventId/schedule", eventScheduleRouter);

export default eventRouter;
