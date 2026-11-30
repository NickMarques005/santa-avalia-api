import { formController } from "@domains/forms/controllers/form.controller";
import { formRevisionController } from "@domains/forms/controllers/formRevision.controller";
import { Router } from "express";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import formVersionFormRouter from "@domains/formVersions/routes/formVersion.form.routes";
import { formLibraryBinRouter } from "./formBin.routes";

/**
 * Forms `single` — biblioteca pessoal do usuário, fora de contexto de evento.
 * Ownership (só o dono acessa) é garantida no controller/service, não aqui.
 */
const router = Router();

// `apiRateLimitMiddleware` usa strategy "user" (chave = req.user.uid) — tem
// que vir DEPOIS de isAuthenticatedMiddleware, senão req.user ainda não
// existe e toda requisição cai no fallback por IP (rate limit por usuário
// fica sem efeito nestas rotas).
router.use(isAuthenticatedMiddleware);
router.use(requireActiveAccountMiddleware);
router.use(apiRateLimitMiddleware);

router.post("/", formController.createForm);
router.get("/", formController.retrieveAllForms);
router.post("/from-template/:templateId", formController.useTemplate);

// Segmentos estáticos — precisam vir antes de "/:id", senão Express casa
// "/me", "/recent", "/overview", "/builder-stats", "/presence" e "/view/:viewToken" como se
// fossem o parâmetro :id.
router.get("/me", formController.retrieveMyForms);
router.get("/recent", formController.retrieveRecentForms);
router.get("/importable-recent", formController.retrieveImportableRecentForms);
router.get("/importable-events", formController.retrieveImportableEventFolders);
router.get("/import-items", formController.retrieveFormItemsForImport);
router.get("/overview", formController.retrieveFormsOverview);
router.get("/builder-stats", formController.retrieveBuilderStats);
router.get("/presence", formController.retrieveFormsPresence);
router.get("/presence/editing-now", formController.retrieveFormsEditingNow);
router.get("/view/:viewToken", formController.retrieveFormByViewToken);
router.post("/restore", formController.restoreManyForms);
// Lixeira da biblioteca (forms individuais do próprio usuário)
router.use("/bin", formLibraryBinRouter);

router.get("/:id", formController.retrieveFormById);
router.get("/:id/videos/:videoFile/url", formController.getVideoUrl);
router.patch("/:id", formController.updateForm);
router.delete("/:id", formController.deleteForm);
router.post("/:id/duplicate", formController.duplicateForm);
router.post("/:id/duplicate-into-mine", formController.duplicateIntoMine);
router.post("/:id/save-as-template", formController.saveAsTemplate);
router.post("/:id/attach-to-events", formController.attachToEvents);
router.post("/:id/publish", formController.publishForm);
router.post("/:id/unpublish", formController.unpublishForm);
router.post("/:id/archive", formController.archiveForm);
router.post("/:id/restore", formController.restoreForm);
router.post("/:id/view-link", formController.createOrGetViewLink);
router.post("/:id/view-link/regenerate", formController.regenerateViewLink);
router.delete("/:id/view-link", formController.deleteViewLink);
router.use("/:id/versions", formVersionFormRouter);

// Revisão do form publicado da biblioteca (PLANO_REVISAO_FORM_BIBLIOTECA). Permissão (`canEditForm`) no serviço;
// sem pausa (não há avaliações), então sem `pause-preview`.
router.get("/:id/revision", formRevisionController.get);
router.get("/:id/revision/diff", formRevisionController.diff);
router.post("/:id/revision", formRevisionController.open);
router.patch("/:id/revision", formRevisionController.updateDraft);
router.delete("/:id/revision", formRevisionController.discard);
router.post("/:id/revision/publish", formRevisionController.publish);

export default router;
