import { Router } from "express";
import { adminUserManagementController } from "../controllers/adminUserManagement.controller";

const adminUserManagementRouter = Router();

// GET    /admin/users - Listar usuários com paginação e filtros
adminUserManagementRouter.get("/", adminUserManagementController.listUsers);

// POST   /admin/users - Criar usuário manualmente
adminUserManagementRouter.post("/", adminUserManagementController.createUser);

// GET    /admin/users/stats - Estatísticas gerais (deve vir antes de /:id)
adminUserManagementRouter.get(
  "/stats",
  adminUserManagementController.getUserManagementStats,
);

// DELETE /admin/users/batch - Mover múltiplos usuários para a lixeira (deve vir antes de /:id)
adminUserManagementRouter.delete(
  "/batch",
  adminUserManagementController.removeManyUsersToTrash,
);

// GET    /admin/users/:id - Buscar usuário por ID
adminUserManagementRouter.get(
  "/:id",
  adminUserManagementController.getUserById,
);

// PATCH  /admin/users/:id - Atualizar dados do usuário
adminUserManagementRouter.patch(
  "/:id",
  adminUserManagementController.updateUser,
);

// DELETE /admin/users/:id - Mover usuário para lixeira (soft delete)
adminUserManagementRouter.delete(
  "/:id",
  adminUserManagementController.removeUserToTrash,
);

export default adminUserManagementRouter;
