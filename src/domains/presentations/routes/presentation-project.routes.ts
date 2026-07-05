import { Router } from "express";
import { presentationProjectController } from "../controllers/presentation-project.controller";

const presentationProjectRouter = Router({ mergeParams: true });

presentationProjectRouter.post("/", presentationProjectController.createProject);
presentationProjectRouter.get("/", presentationProjectController.listProjects);
presentationProjectRouter.get("/:projectId", presentationProjectController.getProject);
presentationProjectRouter.patch("/:projectId", presentationProjectController.updateProject);
presentationProjectRouter.delete("/:projectId", presentationProjectController.deleteProject);

export default presentationProjectRouter;
