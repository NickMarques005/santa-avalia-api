import { Router } from "express";
import { adminSystemController } from "../controllers/adminSystem.controller";

const adminSystemRouter = Router();

// GET /admin/system/health — banco, Redis, armazenamento, filas e processo
adminSystemRouter.get("/health", adminSystemController.getHealth);

export default adminSystemRouter;
