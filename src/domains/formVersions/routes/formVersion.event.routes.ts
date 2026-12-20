import { Router } from "express";
import { formVersionEventController } from "../controllers/formVersion.event.controller";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";
import { requireFormEditorRole } from "@domains/forms/helpers/formEditorRole.helper";

/** Mounted em /events/:eventId/forms/:id/versions (dentro de form.event.routes.ts). */
const formVersionEventRouter = Router({ mergeParams: true });

// Leitura: qualquer membro autenticado (mesmo padrão de GET / e GET /:id de forms).
formVersionEventRouter.get("/", formVersionEventController.listVersions);
formVersionEventRouter.get("/:versionId", formVersionEventController.retrieveVersionById);

// Criação de checkpoint é mutação — requer canManageResources (mesmo padrão de publish/archive/restore).
formVersionEventRouter.post(
  "/",
  loadEvent,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  formVersionEventController.createVersion,
);

// Excluir versão / limpar histórico são mutações — mesmo gate de canManageResources.
formVersionEventRouter.delete(
  "/:versionId",
  loadEvent,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  formVersionEventController.deleteVersion,
);
formVersionEventRouter.delete(
  "/",
  loadEvent,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  formVersionEventController.clearVersions,
);

export default formVersionEventRouter;
