import { Router } from "express";
import { projectController } from "../controllers/project.controller";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";
import { requireOrganizer } from "@middlewares/requireOrganizer.middleware";

const projectEventRouter = Router({ mergeParams: true });

// Leitura: qualquer membro autenticado
projectEventRouter.get("/", projectController.getAllProjects);
projectEventRouter.get("/:projectId", projectController.getProjectById);

// Criação e edição: requer canManageProjects
projectEventRouter.post(
  "/",
  loadEvent,
  requireEventPermission("canManageProjects"),
  projectController.createProject,
);

projectEventRouter.patch(
  "/:projectId",
  loadEvent,
  requireEventPermission("canManageProjects"),
  projectController.updateProject,
);

projectEventRouter.patch(
  "/:projectId/publish",
  loadEvent,
  requireEventPermission("canManageProjects"),
  projectController.publishProject,
);

projectEventRouter.post(
  "/:projectId/link-discipline/:disciplineId",
  loadEvent,
  requireEventPermission("canManageProjects"),
  projectController.linkDiscipline,
);

// Arquivo / restauração: apenas organizer
projectEventRouter.patch(
  "/:projectId/archive",
  loadEvent,
  requireOrganizer,
  projectController.archiveProject,
);

projectEventRouter.patch(
  "/:projectId/unarchive",
  loadEvent,
  requireOrganizer,
  projectController.unarchiveProject,
);

// Remoção: apenas organizer
projectEventRouter.delete(
  "/:projectId",
  loadEvent,
  requireOrganizer,
  projectController.deleteProject,
);

export default projectEventRouter;
