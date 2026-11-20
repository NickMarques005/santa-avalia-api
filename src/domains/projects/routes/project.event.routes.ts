import { Router } from "express";
import { projectController } from "../controllers/project.controller";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventOpen } from "@middlewares/requireEventOpen.middleware";
import { requireEventNotStarted, requireProjectEditsOpen } from "@middlewares/requireEventPhase.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";
import { requireOrganizer } from "@middlewares/requireOrganizer.middleware";
import { requireOrganizerOrAdmin } from "@middlewares/requireOrganizerOrAdmin.middleware";
import formAssignmentProjectRouter from "@domains/formAssignments/routes/formAssignment.project.routes";
import eventSessionProjectRouter from "@domains/eventSessions/routes/eventSession.project.routes";
import { consolidatedRouter, projectResultRouter } from "@domains/evaluations/routes/consolidation.routes";

const projectEventRouter = Router({ mergeParams: true });

// Leitura: qualquer membro autenticado
projectEventRouter.get("/", projectController.getAllProjects);
projectEventRouter.get("/:projectId", projectController.getProjectById);

// FormAssignment — vínculo formulário×projeto (Tarefa 3, Fase 4)
projectEventRouter.use("/:projectId/form-assignments", formAssignmentProjectRouter);

// Consolidação (Fase 4b): nota consolidada de 1 vínculo e resultado/posição do projeto — só leitura da gestão.
projectEventRouter.use("/:projectId/form-assignments/:formAssignmentId/consolidated", consolidatedRouter);
projectEventRouter.use("/:projectId/result", projectResultRouter);

// Sessões do evento designadas a este projeto (RDN Sessões do Evento, seção 3)
projectEventRouter.use("/:projectId/sessions", eventSessionProjectRouter);

// Criação e edição: requer canManageResources
projectEventRouter.post(
  "/",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireProjectEditsOpen("criar projetos"),
  projectController.createProject,
);

// Importação CSV — mesmas guardas do create unitário ("/batch" nunca colide com "/:projectId/…")
projectEventRouter.post(
  "/batch",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireProjectEditsOpen("importar projetos"),
  projectController.importProjects,
);

// Bulk-archive: literal "/archive" precisa ser registrada ANTES de
// "/:projectId" abaixo — senão o Express casa "archive" como :projectId e
// nunca chega no handler de bulk (mesmo cuidado não se aplica ao bulk-delete,
// que usa "/" raiz — root nunca colide com um path de 1 segmento).
projectEventRouter.patch(
  "/archive",
  loadEvent,
  requireEventOpen,
  requireOrganizer,
  projectController.archiveManyProjects,
);

projectEventRouter.patch(
  "/:projectId",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireProjectEditsOpen("editar o projeto"),
  projectController.updateProject,
);

// Publicação (RDN 3.6) — canManageResources para publish/unpublish normal;
// override de emergência é ação de risco elevado, organizer/admin.
// Bulk-publish: mesma permissão do publish singular; "/publish" (1 segmento) nunca colide com
// "/:projectId/publish" (2 segmentos) nem com o POST "/" de criação.
projectEventRouter.post(
  "/publish",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  projectController.publishManyProjects,
);

projectEventRouter.post(
  "/:projectId/publish",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  projectController.publishProject,
);

projectEventRouter.post(
  "/:projectId/unpublish",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  // Em andamento, tirar um projeto do evento é a retirada de emergência (abaixo), que preserva o trabalho já feito.
  requireEventNotStarted("despublicar o projeto — para retirá-lo do evento, use a retirada de emergência (organizador)"),
  projectController.unpublishProject,
);

projectEventRouter.post(
  "/:projectId/unpublish/emergency-override",
  loadEvent,
  requireEventOpen,
  requireOrganizerOrAdmin,
  projectController.emergencyUnpublishProject,
);

projectEventRouter.post(
  "/:projectId/link-discipline/:disciplineId",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireProjectEditsOpen("alterar as disciplinas do projeto"),
  projectController.linkDiscipline,
);

// Arquivo / restauração: apenas organizer
projectEventRouter.patch(
  "/:projectId/archive",
  loadEvent,
  requireEventOpen,
  requireOrganizer,
  projectController.archiveProject,
);

projectEventRouter.patch(
  "/:projectId/unarchive",
  loadEvent,
  requireEventOpen,
  requireOrganizer,
  projectController.unarchiveProject,
);

// Remoção: apenas organizer
projectEventRouter.delete(
  "/:projectId",
  loadEvent,
  requireEventOpen,
  requireOrganizer,
  projectController.deleteProject,
);

// Bulk-delete: mesmo nível de permissão do delete singular
projectEventRouter.delete(
  "/",
  loadEvent,
  requireEventOpen,
  requireOrganizer,
  projectController.deleteManyProjects,
);

export default projectEventRouter;
