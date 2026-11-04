import { Router } from "express";
import { adminStorageController } from "../controllers/adminStorage.controller";

const adminStorageRouter = Router();

// GET    /admin/storage/overview     — uso por grupo, total e maiores arquivos (cache de 5 min; ?refresh=true)
adminStorageRouter.get("/overview", adminStorageController.getOverview);

// GET    /admin/storage/browse       — uma pasta por vez (?prefix=&cursor=&limit=)
adminStorageRouter.get("/browse", adminStorageController.browse);

// GET    /admin/storage/signed-url   — URL curta para abrir/baixar qualquer arquivo (?key=)
adminStorageRouter.get("/signed-url", adminStorageController.getSignedUrl);

// GET    /admin/storage/orphans      — arquivos que nenhum documento cita (cache de 10 min; ?refresh=true)
adminStorageRouter.get("/orphans", adminStorageController.scanOrphans);

// GET    /admin/storage/usages       — onde o arquivo é usado (?key=)
adminStorageRouter.get("/usages", adminStorageController.getUsages);

// GET    /admin/storage/files        — lista plana paginada (?page=&limit=&sort=&kind=&status=&group=)
adminStorageRouter.get("/files", adminStorageController.listFiles);

// DELETE /admin/storage/files       — apaga arquivos (pula os que ainda estão em uso, salvo force)
adminStorageRouter.delete("/files", adminStorageController.deleteFiles);

export default adminStorageRouter;
