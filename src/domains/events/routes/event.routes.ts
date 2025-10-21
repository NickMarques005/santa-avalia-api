import { Router } from "express";
import { eventController } from "../controllers/event.controller";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import projectEventRouter from "@domains/projects/routes/project.event.routes";
import disciplineEventRouter from "@domains/discipline/routes/discipline.event.routes";

const eventRouter = Router();

eventRouter.use(isAuthenticatedMiddleware); // Middleware para autenticação da rota

// Criar evento
eventRouter.post("/", eventController.createEvent);

// Listar todos os eventos
eventRouter.get("/", eventController.retrieveAllEvents);

// Obter um evento específico
eventRouter.get("/:id", eventController.retrieveEventById);

// Obter um evento específico pelo slug
eventRouter.get("/slug/:slug", eventController.retrieveEventBySlug);

// Atualizar um evento específico
eventRouter.put("/:id", eventController.updateEvent);

// Deletar um evento específico
eventRouter.delete("/:id", eventController.deleteEvent);

// Sub-rotas para projetos e disciplinas
eventRouter.use("/:eventId/projects", projectEventRouter);        // Necessita autenticação
eventRouter.use("/:eventId/disciplines", disciplineEventRouter);  // Necessita autenticação
// Sub-rotas para avaliações e relatórios
//eventRouter.use("/:eventId/evaluations", evaluationEventRouter);  // Necessita autenticação
//eventRouter.use("/:eventId/reports", reportEventRouter);  // Necessita autenticação
// Sub-rotas para arquivos do evento
//eventRouter.use("/:eventId/files", fileEventRouter);  // Necessita autenticação

export default eventRouter;