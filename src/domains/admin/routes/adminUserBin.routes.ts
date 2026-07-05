import { Router } from "express";
import { adminUserBinController } from "../controllers/adminUserBin.controller";

const adminUserBinRouter = Router();

// GET    /admin/users/bin         — lista lixeira
adminUserBinRouter.get("/", adminUserBinController.listBinUsers);

// PATCH  /admin/users/bin/restore-all   — restaurar todos (deve vir antes de /:id)
adminUserBinRouter.patch(
  "/restore-all",
  adminUserBinController.restoreAllUsers,
);

// PATCH  /admin/users/bin/restore-batch — restaurar múltiplos (deve vir antes de /:id)
adminUserBinRouter.patch(
  "/restore-batch",
  adminUserBinController.restoreManyUsers,
);

// PATCH  /admin/users/bin/:id/restore — restaurar individual
adminUserBinRouter.patch("/:id/restore", adminUserBinController.restoreUser);

// DELETE /admin/users/bin         — esvaziar lixeira (deve vir antes de /:id)
adminUserBinRouter.delete("/", adminUserBinController.emptyBin);

// DELETE /admin/users/bin/batch   — excluir permanentemente múltiplos (deve vir antes de /:id)
adminUserBinRouter.delete(
  "/batch",
  adminUserBinController.permanentDeleteManyUsers,
);

// DELETE /admin/users/bin/:id     — deletar permanentemente
adminUserBinRouter.delete("/:id", adminUserBinController.permanentDeleteUser);

export default adminUserBinRouter;
