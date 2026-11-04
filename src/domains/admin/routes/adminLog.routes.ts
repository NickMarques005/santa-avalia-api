import { Router } from "express";
import { adminLogController } from "../controllers/adminLog.controller";

const adminLogRouter = Router();

// GET /admin/logs          — lista paginada com filtros (nível, categoria, busca, período)
adminLogRouter.get("/", adminLogController.listLogs);

// GET /admin/logs/summary  — contagem das últimas 24h por nível + série de 7 dias
adminLogRouter.get("/summary", adminLogController.getSummary);

export default adminLogRouter;
