import { Router } from "express";
import { pushDeviceController } from "../controllers/pushDevice.controller";

// Montado em /api/notifications/push (auth + conta ativa + rate limit já vêm do notificationRouter).
const router = Router();

// POST /devices — registra/renova o token FCM deste navegador (idempotente por token)
router.post("/devices", pushDeviceController.register);
// GET /devices — dispositivos com push ativo do usuário (sem expor tokens)
router.get("/devices", pushDeviceController.list);
// POST /devices/unregister — remove pelo token (sign-out / desativar neste dispositivo)
router.post("/devices/unregister", pushDeviceController.removeByToken);
// DELETE /devices/:id — remove um dispositivo da lista de dispositivos
router.delete("/devices/:id", pushDeviceController.remove);
// POST /test — push de teste para os próprios dispositivos (cooldown em Redis)
router.post("/test", pushDeviceController.sendTest);

export default router;
