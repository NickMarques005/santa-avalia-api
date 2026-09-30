import { Router } from "express";
import { notificationPreferenceController } from "../controllers/notificationPreference.controller";

const router = Router();

// GET /api/settings/notifications — busca (auto-provisiona se ainda não existir)
router.get("/", notificationPreferenceController.get);
// PATCH /api/settings/notifications — atualização parcial (matriz categoria × canal e chave geral de push)
router.patch("/", notificationPreferenceController.update);

export default router;
