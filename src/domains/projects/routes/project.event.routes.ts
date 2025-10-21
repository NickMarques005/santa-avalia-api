import { Router } from "express";
import { projectController } from "../controllers/project.controller";

const projectEventRouter = Router({ mergeParams: true });

// Necessita de autenticação
// Rotas de Projetos de eventos /events/:eventId/projects

projectEventRouter.post("/", projectController.createProject);
projectEventRouter.get("/", projectController.getAllProjects);
projectEventRouter.get(
  "/:projectId",
  projectController.getProjectById
);
projectEventRouter.put(
  "/:projectId",
  projectController.updateProject
);
projectEventRouter.patch(
  "/:projectId/publish",
  projectController.publishProject
);
projectEventRouter.patch(
  "/:projectId/archive",
  projectController.archiveProject
);
projectEventRouter.delete(
  "/:projectId",
  projectController.deleteProject
);
projectEventRouter.post(
  "/:projectId/link-discipline/:disciplineId",
  projectController.linkDiscipline
);

export default projectEventRouter;