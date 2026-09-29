import { Router } from "express";
import { formVersionFormController } from "../controllers/formVersion.form.controller";

/** Mounted em /forms/:id/versions (dentro de form.routes.ts). */
const formVersionFormRouter = Router({ mergeParams: true });

formVersionFormRouter.post("/", formVersionFormController.createVersion);
formVersionFormRouter.get("/", formVersionFormController.listVersions);
formVersionFormRouter.get("/:versionId", formVersionFormController.retrieveVersionById);
formVersionFormRouter.post("/:versionId/restore", formVersionFormController.restoreVersion);
formVersionFormRouter.delete("/:versionId", formVersionFormController.deleteVersion);
formVersionFormRouter.delete("/", formVersionFormController.clearVersions);

export default formVersionFormRouter;
