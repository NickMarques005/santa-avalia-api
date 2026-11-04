import { formController } from "@domains/forms/controllers/form.controller";
import { Router } from "express";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import formVersionFormRouter from "@domains/formVersions/routes/formVersion.form.routes";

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
// "/me", "/recent", "/overview", "/builder-stats" e "/view/:viewToken" como se
// fossem o parâmetro :id.
router.get("/me", formController.retrieveMyForms);
router.get("/recent", formController.retrieveRecentForms);
router.get("/importable-recent", formController.retrieveImportableRecentForms);
router.get("/importable-events", formController.retrieveImportableEventFolders);
router.get("/import-items", formController.retrieveFormItemsForImport);
router.get("/overview", formController.retrieveFormsOverview);
router.get("/builder-stats", formController.retrieveBuilderStats);
router.get("/view/:viewToken", formController.retrieveFormByViewToken);

router.get("/:id", formController.retrieveFormById);
router.get("/:id/videos/:videoFile/url", formController.getVideoUrl);
router.patch("/:id", formController.updateForm);
router.delete("/:id", formController.deleteForm);
router.post("/:id/duplicate", formController.duplicateForm);
router.post("/:id/duplicate-into-mine", formController.duplicateIntoMine);
router.post("/:id/save-as-template", formController.saveAsTemplate);
router.post("/:id/apply-template/:templateId", formController.applyTemplate);
router.post("/:id/attach-to-events", formController.attachToEvents);
router.post("/:id/publish", formController.publishForm);
router.post("/:id/unpublish", formController.unpublishForm);
router.post("/:id/archive", formController.archiveForm);
router.post("/:id/restore", formController.restoreForm);
router.post("/:id/view-link", formController.createOrGetViewLink);
router.post("/:id/view-link/regenerate", formController.regenerateViewLink);
router.delete("/:id/view-link", formController.deleteViewLink);
router.use("/:id/versions", formVersionFormRouter);

export default router;
