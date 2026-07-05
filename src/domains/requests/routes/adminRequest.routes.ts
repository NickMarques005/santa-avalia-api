import { Router } from "express";
import { adminRequestController } from "../controllers/adminRequest.controller";

const adminRequestRouter = Router();

// GET    /admin/requests                     — listar solicitações com filtros
adminRequestRouter.get("/", adminRequestController.listRequests);

// GET    /admin/requests/pending-count       — contagem de solicitações não respondidas
adminRequestRouter.get("/pending-count", adminRequestController.getPendingCount);

// Rotas batch devem vir antes de /:id para não conflitar com o parâmetro dinâmico
// POST   /admin/requests/batch/approve       — aprovar múltiplas solicitações
adminRequestRouter.post("/batch/approve", adminRequestController.approveManyRequests);

// DELETE /admin/requests/batch               — remover múltiplas solicitações
adminRequestRouter.delete("/batch", adminRequestController.deleteManyRequests);

// GET    /admin/requests/:id                 — buscar solicitação específica por id
adminRequestRouter.get("/:id", adminRequestController.getRequestById);

// PATCH  /admin/requests/:id/approve         — aprovar solicitação
adminRequestRouter.patch("/:id/approve", adminRequestController.approveRequest);

// PATCH  /admin/requests/:id/reject          — rejeitar solicitação
adminRequestRouter.patch("/:id/reject", adminRequestController.rejectRequest);

// DELETE /admin/requests/:id                 — remover solicitação (limpeza)
adminRequestRouter.delete("/:id", adminRequestController.deleteRequest);

export default adminRequestRouter;
