import { Router } from "express";
import { formEventController } from "../controllers/form.event.controller";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventOpen } from "@middlewares/requireEventOpen.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";
import formAssignmentFormRouter from "@domains/formAssignments/routes/formAssignment.form.routes";
import formVersionEventRouter from "@domains/formVersions/routes/formVersion.event.routes";

const formEventRouter = Router({ mergeParams: true });

// Leitura: qualquer membro autenticado
formEventRouter.get("/", formEventController.retrieveAllForms);
formEventRouter.get("/:id", formEventController.retrieveFormById);
formEventRouter.get("/:id/videos/:videoFile/url", formEventController.getVideoUrl);

// FormAssignment — vínculos deste form com projetos (Tarefa 3, Fase E)
formEventRouter.use("/:id/form-assignments", formAssignmentFormRouter);

// FormVersion — checkpoints restauráveis (sem restore aqui; forms `event` restauram via Yjs)
formEventRouter.use("/:id/versions", formVersionEventRouter);

// Mutações: requer canManageResources (criar/editar/remover projetos,
// formulários e disciplinas do evento — mesmo padrão de Project/Discipline).
formEventRouter.post(
  "/",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  formEventController.createForm,
);

formEventRouter.post(
  "/from-template/:templateId",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  formEventController.useTemplate,
);

formEventRouter.post(
  "/apply-template",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  formEventController.applyTemplate,
);

formEventRouter.post(
  "/from-own",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  formEventController.createFromOwnForm,
);

formEventRouter.patch(
  "/:id",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  formEventController.updateForm,
);

formEventRouter.delete(
  "/:id",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  formEventController.deleteForm,
);

// Bulk-delete: mesmo nível de permissão do delete singular
formEventRouter.delete(
  "/",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  formEventController.deleteManyForms,
);

formEventRouter.post(
  "/:id/duplicate",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  formEventController.duplicateForm,
);

// Bulk-publish: mesmo nível de permissão do publish singular ("/publish" tem 1 segmento — não
// colide com "/:id/publish").
formEventRouter.post(
  "/publish",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  formEventController.publishManyForms,
);

formEventRouter.post(
  "/:id/publish",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  formEventController.publishForm,
);

formEventRouter.post(
  "/:id/unpublish",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  formEventController.unpublishForm,
);

formEventRouter.post(
  "/:id/archive",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  formEventController.archiveForm,
);

// Bulk-archive: mesmo nível de permissão do archive singular
formEventRouter.post(
  "/archive",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  formEventController.archiveManyForms,
);

formEventRouter.post(
  "/:id/restore",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  formEventController.restoreForm,
);

export default formEventRouter;
