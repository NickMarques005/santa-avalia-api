import { Router } from "express";
import { disciplineController } from "../controllers/discipline.controller";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";
import { requireOrganizer } from "@middlewares/requireOrganizer.middleware";

const disciplineEventRouter = Router({ mergeParams: true });

// GET: qualquer membro autenticado pode visualizar
disciplineEventRouter.get("/", disciplineController.getAllDisciplines);
disciplineEventRouter.get("/:id", disciplineController.getDisciplineById);

// Mutações: requer permissão de edição do evento
disciplineEventRouter.post(
  "/",
  loadEvent,
  requireEventPermission("canEditEvent"),
  disciplineController.createDiscipline,
);

disciplineEventRouter.patch(
  "/:id",
  loadEvent,
  requireEventPermission("canEditEvent"),
  disciplineController.updateDiscipline,
);

// Delete: apenas organizer
disciplineEventRouter.delete(
  "/:id",
  loadEvent,
  requireOrganizer,
  disciplineController.deleteDiscipline,
);

export default disciplineEventRouter;
