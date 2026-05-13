import { Router } from "express";
import { adminRequestController } from "../controllers/adminRequest.controller";

const adminRequestRouter = Router();

// GET    /admin/requests           — listar solicitações com filtros
adminRequestRouter.get("/", adminRequestController.listRequests);

// PATCH  /admin/requests/:id/approve — aprovar solicitação
adminRequestRouter.patch("/:id/approve", adminRequestController.approveRequest);

// PATCH  /admin/requests/:id/reject  — rejeitar solicitação
adminRequestRouter.patch("/:id/reject", adminRequestController.rejectRequest);

export default adminRequestRouter;
