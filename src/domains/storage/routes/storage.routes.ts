import { Router } from "express";
import multer from "multer";
import { storageController } from "../controllers/storage.controller";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { formScreenshotThrottleMiddleware } from "../middlewares/formScreenshotThrottle.middleware";

const router = Router();

router.use(apiRateLimitMiddleware);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

// POST /api/storage/upload — faz upload de imagem para pasta temp no Cloudinary
router.post(
  "/upload",
  isAuthenticatedMiddleware,
  requireActiveAccountMiddleware,
  upload.single("file"),
  formScreenshotThrottleMiddleware,
  storageController.uploadFile,
);

// POST /api/storage/video/init e /complete — vídeo do formulário: envio direto ao R2 (URL pré-assinada), sem passar pelo multer.
router.post("/video/init", isAuthenticatedMiddleware, requireActiveAccountMiddleware, storageController.initVideoUpload);
router.get("/video/preview-url", isAuthenticatedMiddleware, requireActiveAccountMiddleware, storageController.previewVideoUrl);
router.post("/video/complete", isAuthenticatedMiddleware, requireActiveAccountMiddleware, storageController.completeVideoUpload);

// DELETE /api/storage/image?imageId=santaavalia/temp/abc123 — remove imagem pelo publicId
router.delete(
  "/image",
  isAuthenticatedMiddleware,
  requireActiveAccountMiddleware,
  storageController.deleteImage,
);

export default router;
