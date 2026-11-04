import { Router } from "express";
import { disciplineController } from "../controllers/discipline.controller";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventOpen } from "@middlewares/requireEventOpen.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";
import { requireOrganizer } from "@middlewares/requireOrganizer.middleware";

const disciplineEventRouter = Router({ mergeParams: true });

// GET: qualquer membro autenticado pode visualizar
disciplineEventRouter.get("/", disciplineController.getAllDisciplines);
disciplineEventRouter.get("/:id", disciplineController.getDisciplineById);

// Mutações: requer canManageResources (criar/editar/remover projetos,
// formulários e disciplinas do evento — RDN 3.1, alinhado com Project).
disciplineEventRouter.post(
  "/",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  disciplineController.createDiscipline,
);

disciplineEventRouter.post(
  "/batch",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  disciplineController.createManyDisciplines,
);

disciplineEventRouter.post(
  "/apply-template",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  disciplineController.applyTemplate,
);

disciplineEventRouter.post(
  "/:id/save-as-template",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  disciplineController.saveAsTemplate,
);

disciplineEventRouter.patch(
  "/:id",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  disciplineController.updateDiscipline,
);

disciplineEventRouter.post(
  "/:id/projects/unlink",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  disciplineController.unlinkDisciplineProjects,
);

// Delete: apenas organizer
disciplineEventRouter.delete(
  "/:id",
  loadEvent,
  requireEventOpen,
  requireOrganizer,
  disciplineController.deleteDiscipline,
);

// Bulk-delete: mesmo nível de permissão do delete singular
disciplineEventRouter.delete(
  "/",
  loadEvent,
  requireEventOpen,
  requireOrganizer,
  disciplineController.deleteManyDisciplines,
);

export default disciplineEventRouter;
