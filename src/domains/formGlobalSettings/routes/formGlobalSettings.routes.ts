import { Router } from "express";
import { formGlobalSettingsController } from "../controllers/formGlobalSettings.controller";

const router = Router();

// GET /api/settings/form-builder — busca (auto-provisiona se ainda não existir)
router.get("/", formGlobalSettingsController.get);
// PATCH /api/settings/form-builder — atualização parcial
router.patch("/", formGlobalSettingsController.update);

export default router;
