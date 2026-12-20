import { Router } from "express";
import { formEventController } from "../controllers/form.event.controller";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventOpen } from "@middlewares/requireEventOpen.middleware";
import { requireEventNotStarted } from "@middlewares/requireEventPhase.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";
import formAssignmentFormRouter from "@domains/formAssignments/routes/formAssignment.form.routes";
import formVersionEventRouter from "@domains/formVersions/routes/formVersion.event.routes";
import { formRevisionController } from "../controllers/formRevision.controller";
import { formEventBinRouter } from "./formBin.routes";
import { requireFormEditorRole } from "../helpers/formEditorRole.helper";

const formEventRouter = Router({ mergeParams: true });

// Lixeira — antes de "/:id"
formEventRouter.use("/bin", formEventBinRouter);

// Leitura: qualquer membro autenticado
formEventRouter.get("/", formEventController.retrieveAllForms);
formEventRouter.get("/:id", formEventController.retrieveFormById);
formEventRouter.get("/:id/videos/:videoFile/url", formEventController.getVideoUrl);

// FormAssignment — vínculos deste form com projetos
formEventRouter.use("/:id/form-assignments", formAssignmentFormRouter);

// FormVersion — checkpoints restauráveis (sem restore aqui; forms `event` restauram via Yjs)
formEventRouter.use("/:id/versions", formVersionEventRouter);

// Mutações: requer canManageResources (criar/editar/remover projetos,
// formulários e disciplinas do evento — mesmo padrão de Project/Discipline) e cargo de Gerente ou acima:
// o Avaliador nunca mexe em formulários, nem com canManageResources no preset Aberto.
formEventRouter.post(
  "/",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  formEventController.createForm,
);

formEventRouter.post(
  "/from-template/:templateId",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  formEventController.useTemplate,
);

formEventRouter.post(
  "/apply-template",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  formEventController.applyTemplate,
);

formEventRouter.post(
  "/from-own",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  formEventController.createFromOwnForm,
);

formEventRouter.patch(
  "/:id",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  formEventController.updateForm,
);

formEventRouter.delete(
  "/:id",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  formEventController.deleteForm,
);

// Bulk-delete: mesmo nível de permissão do delete singular
formEventRouter.delete(
  "/",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  formEventController.deleteManyForms,
);

formEventRouter.post(
  "/:id/duplicate",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  formEventController.duplicateForm,
);

// Bulk-publish: mesmo nível de permissão do publish singular ("/publish" tem 1 segmento — não
// colide com "/:id/publish").
formEventRouter.post(
  "/publish",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  formEventController.publishManyForms,
);

formEventRouter.post(
  "/:id/publish",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  formEventController.publishForm,
);

formEventRouter.post(
  "/:id/unpublish",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  // Em andamento, o conteúdo de um form publicado muda pela revisão; despublicar tiraria a base das avaliações.
  requireEventNotStarted("despublicar o formulário — para alterá-lo, abra uma revisão"),
  formEventController.unpublishForm,
);

formEventRouter.post(
  "/:id/archive",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  formEventController.archiveForm,
);

// Bulk-archive: mesmo nível de permissão do archive singular
formEventRouter.post(
  "/archive",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  formEventController.archiveManyForms,
);

// Desarquivar em lote: mesmo nível de permissão do restore singular
formEventRouter.post(
  "/restore",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  formEventController.restoreManyForms,
);

formEventRouter.post(
  "/:id/restore",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  formEventController.restoreForm,
);

// Revisão do form PUBLICADO. Ler/editar o rascunho = quem edita formulários;
// abrir, publicar e descartar mexem em avaliações (pausa, notas, reabertura) ⇒ exigem também canManageEvaluations.
const revisionRead = [loadEvent, requireEventPermission("canManageResources"), requireFormEditorRole];
const revisionManage = [
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  requireEventPermission("canManageEvaluations"),
];
formEventRouter.get("/:id/revision", ...revisionRead, formRevisionController.get);
formEventRouter.get("/:id/revision/diff", ...revisionRead, formRevisionController.diff);
formEventRouter.get("/:id/revision/pause-preview", ...revisionRead, formRevisionController.pausePreview);
formEventRouter.post("/:id/revision", ...revisionManage, formRevisionController.open);
formEventRouter.patch(
  "/:id/revision",
  loadEvent,
  requireEventOpen,
  requireEventPermission("canManageResources"),
  requireFormEditorRole,
  formRevisionController.updateDraft,
);
formEventRouter.delete("/:id/revision", ...revisionManage, formRevisionController.discard);
formEventRouter.post("/:id/revision/publish", ...revisionManage, formRevisionController.publish);

export default formEventRouter;
