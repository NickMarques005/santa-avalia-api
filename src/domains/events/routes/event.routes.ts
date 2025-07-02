import { Router } from "express";
import projectRoutes from "../../projects/routes/project.routes";
import disciplineRoutes from "../../discipline/routes/discipline.routes";
import { eventController } from "../controllers/event.controller";

const router = Router();

// Criar evento
router.post("/", eventController.createEvent);

// Listar todos os eventos
router.get("/", eventController.retrieveAllEvents);

// Obter um evento específico
router.get("/:id", eventController.retrieveEventById);

// Atualizar um evento específico
router.put("/:id", eventController.updateEvent);

// Deletar um evento específico
router.delete("/:id", eventController.deleteEvent);

// Sub-rotas para projetos e disciplinas
router.use("/:eventId/projects", projectRoutes);
router.use("/:eventId/disciplines", disciplineRoutes);

export default router;