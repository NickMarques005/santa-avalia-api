import { Router } from "express";
import { accessPolicyController } from "../controllers/accessPolicy.controller";

// Montado em /api/admin/access-policy (guardas de admin vêm do adminRouter).
const router = Router();

router.get("/", accessPolicyController.get);
router.patch("/", accessPolicyController.update);

export default router;
