import { Router } from "express";
import { presentationProjectController } from "../controllers/presentation-project.controller";

const presentationProjectRouter = Router({ mergeParams: true });

presentationProjectRouter.post("/", presentationProjectController.createProject);
presentationProjectRouter.get("/", presentationProjectController.listProjects);
presentationProjectRouter.get("/:projectId", presentationProjectController.getProject);
presentationProjectRouter.patch("/:projectId", presentationProjectController.updateProject);
presentationProjectRouter.delete("/:projectId", presentationProjectController.deleteProject);
presentationProjectRouter.patch("/:projectId/timer", presentationProjectController.controlTimer);

// Vínculo form × projeto (cópia do form da biblioteca)
presentationProjectRouter.post("/:projectId/forms", presentationProjectController.linkForm);
presentationProjectRouter.delete("/:projectId/forms/:formId", presentationProjectController.unlinkForm);

export default presentationProjectRouter;
