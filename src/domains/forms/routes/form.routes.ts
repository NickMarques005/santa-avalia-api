import { formController } from "@domains/forms/controllers/form.controller";
import { formRevisionController } from "@domains/forms/controllers/formRevision.controller";
import { Router } from "express";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import formVersionFormRouter from "@domains/formVersions/routes/formVersion.form.routes";
import { formLibraryBinRouter } from "./formBin.routes";
import { requireFormEditorRole } from "../helpers/formEditorRole.helper";

/**
 * Forms `single` — biblioteca pessoal do usuário, fora de contexto de evento.
 * Ownership (só o dono acessa) é garantida no controller/service, não aqui.
 * Biblioteca e Form Builder são de Gerente ou acima (`requireFormEditorRole`). O Avaliador só alcança a leitura
 * de um form que o serviço já libera para ele (form do evento, vídeo, link de visualização) e a presença.
 */
const router = Router();

// `apiRateLimitMiddleware` usa strategy "user" (chave = req.user.uid) — tem
// que vir DEPOIS de isAuthenticatedMiddleware, senão req.user ainda não
// existe e toda requisição cai no fallback por IP (rate limit por usuário
// fica sem efeito nestas rotas).
router.use(isAuthenticatedMiddleware);
router.use(requireActiveAccountMiddleware);
router.use(apiRateLimitMiddleware);

router.post("/", requireFormEditorRole, formController.createForm);
router.get("/", requireFormEditorRole, formController.retrieveAllForms);
router.post("/from-template/:templateId", requireFormEditorRole, formController.useTemplate);

// Segmentos estáticos — precisam vir antes de "/:id", senão Express casa
// "/me", "/recent", "/overview", "/builder-stats", "/presence" e "/view/:viewToken" como se
// fossem o parâmetro :id.
router.get("/me", requireFormEditorRole, formController.retrieveMyForms);
router.get("/recent", requireFormEditorRole, formController.retrieveRecentForms);
router.get("/importable-recent", requireFormEditorRole, formController.retrieveImportableRecentForms);
router.get("/importable-events", requireFormEditorRole, formController.retrieveImportableEventFolders);
router.get("/import-items", requireFormEditorRole, formController.retrieveFormItemsForImport);
router.get("/overview", requireFormEditorRole, formController.retrieveFormsOverview);
router.get("/builder-stats", requireFormEditorRole, formController.retrieveBuilderStats);
router.get("/presence", formController.retrieveFormsPresence);
router.get("/presence/editing-now", formController.retrieveFormsEditingNow);
router.get("/view/:viewToken", formController.retrieveFormByViewToken);
router.post("/restore", requireFormEditorRole, formController.restoreManyForms);
// Lixeira da biblioteca (forms individuais do próprio usuário)
router.use("/bin", requireFormEditorRole, formLibraryBinRouter);

router.get("/:id", formController.retrieveFormById);
router.get("/:id/videos/:videoFile/url", formController.getVideoUrl);
router.patch("/:id", requireFormEditorRole, formController.updateForm);
router.delete("/:id", requireFormEditorRole, formController.deleteForm);
router.post("/:id/duplicate", requireFormEditorRole, formController.duplicateForm);
router.post("/:id/duplicate-into-mine", requireFormEditorRole, formController.duplicateIntoMine);
router.post("/:id/save-as-template", requireFormEditorRole, formController.saveAsTemplate);
router.post("/:id/attach-to-events", requireFormEditorRole, formController.attachToEvents);
router.post("/:id/publish", requireFormEditorRole, formController.publishForm);
router.post("/:id/unpublish", requireFormEditorRole, formController.unpublishForm);
router.post("/:id/archive", requireFormEditorRole, formController.archiveForm);
router.post("/:id/restore", requireFormEditorRole, formController.restoreForm);
router.post("/:id/view-link", requireFormEditorRole, formController.createOrGetViewLink);
router.post("/:id/view-link/regenerate", requireFormEditorRole, formController.regenerateViewLink);
router.delete("/:id/view-link", requireFormEditorRole, formController.deleteViewLink);
router.use("/:id/versions", requireFormEditorRole, formVersionFormRouter);

// Revisão do form publicado da biblioteca. Permissão (`canEditForm`) no serviço;
// sem pausa (não há avaliações), então sem `pause-preview`.
router.get("/:id/revision", requireFormEditorRole, formRevisionController.get);
router.get("/:id/revision/diff", requireFormEditorRole, formRevisionController.diff);
router.post("/:id/revision", requireFormEditorRole, formRevisionController.open);
router.patch("/:id/revision", requireFormEditorRole, formRevisionController.updateDraft);
router.delete("/:id/revision", requireFormEditorRole, formRevisionController.discard);
router.post("/:id/revision/publish", requireFormEditorRole, formRevisionController.publish);

export default router;
