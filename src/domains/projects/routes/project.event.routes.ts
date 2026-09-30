import { Router } from "express";
import { projectController } from "../controllers/project.controller";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";
import { requireOrganizer } from "@middlewares/requireOrganizer.middleware";
import { requireOrganizerOrAdmin } from "@middlewares/requireOrganizerOrAdmin.middleware";
import formAssignmentProjectRouter from "@domains/formAssignments/routes/formAssignment.project.routes";
import eventSessionProjectRouter from "@domains/eventSessions/routes/eventSession.project.routes";
import evaluationRoundsRouter from "@domains/evaluations/routes/evaluationRounds.routes";

const projectEventRouter = Router({ mergeParams: true });

// Leitura: qualquer membro autenticado
projectEventRouter.get("/", projectController.getAllProjects);
projectEventRouter.get("/:projectId", projectController.getProjectById);

// FormAssignment — vínculo formulário×projeto (Tarefa 3, Fase 4)
projectEventRouter.use("/:projectId/form-assignments", formAssignmentProjectRouter);

// Rounds de avaliação de 1 vínculo formulário×projeto (Tarefa 4, 4.2) — sem
// overlap de path com "/:projectId/form-assignments" acima (aquele só
// define "/"), então a ordem de registro aqui não importa.
projectEventRouter.use(
  "/:projectId/form-assignments/:formAssignmentId/rounds",
  evaluationRoundsRouter,
);

// Sessões do evento designadas a este projeto (RDN Sessões do Evento, seção 3)
projectEventRouter.use("/:projectId/sessions", eventSessionProjectRouter);

// Criação e edição: requer canManageResources
projectEventRouter.post(
  "/",
  loadEvent,
  requireEventPermission("canManageResources"),
  projectController.createProject,
);

// Bulk-archive: literal "/archive" precisa ser registrada ANTES de
// "/:projectId" abaixo — senão o Express casa "archive" como :projectId e
// nunca chega no handler de bulk (mesmo cuidado não se aplica ao bulk-delete,
// que usa "/" raiz — root nunca colide com um path de 1 segmento).
projectEventRouter.patch(
  "/archive",
  loadEvent,
  requireOrganizer,
  projectController.archiveManyProjects,
);

projectEventRouter.patch(
  "/:projectId",
  loadEvent,
  requireEventPermission("canManageResources"),
  projectController.updateProject,
);

// Publicação (RDN 3.6) — canManageResources para publish/unpublish normal;
// override de emergência é ação de risco elevado, organizer/admin.
// Bulk-publish: mesma permissão do publish singular; "/publish" (1 segmento) nunca colide com
// "/:projectId/publish" (2 segmentos) nem com o POST "/" de criação.
projectEventRouter.post(
  "/publish",
  loadEvent,
  requireEventPermission("canManageResources"),
  projectController.publishManyProjects,
);

projectEventRouter.post(
  "/:projectId/publish",
  loadEvent,
  requireEventPermission("canManageResources"),
  projectController.publishProject,
);

projectEventRouter.post(
  "/:projectId/unpublish",
  loadEvent,
  requireEventPermission("canManageResources"),
  projectController.unpublishProject,
);

projectEventRouter.post(
  "/:projectId/unpublish/emergency-override",
  loadEvent,
  requireOrganizerOrAdmin,
  projectController.emergencyUnpublishProject,
);

projectEventRouter.post(
  "/:projectId/link-discipline/:disciplineId",
  loadEvent,
  requireEventPermission("canManageResources"),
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

// Bulk-delete: mesmo nível de permissão do delete singular
projectEventRouter.delete(
  "/",
  loadEvent,
  requireOrganizer,
  projectController.deleteManyProjects,
);

export default projectEventRouter;
