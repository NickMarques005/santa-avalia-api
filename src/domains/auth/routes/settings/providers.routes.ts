import { providersController } from "@domains/auth/controllers/providers.controller";
import { Router } from "express";

const router = Router();

// GET /api/settings/providers
router.get("/", providersController.getLinkedProviders);
// POST /api/settings/providers/link
router.post("/link", providersController.linkProvider);
// POST /api/settings/providers/unlink
router.post("/unlink", providersController.unlinkProvider);


export default router;