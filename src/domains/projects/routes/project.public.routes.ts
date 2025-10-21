import { Router } from "express";
import { projectController } from "../controllers/project.controller";
import { optionalAuthMiddleware } from "@middlewares/optionalAuth.middleware";

const projectPublicRouter = Router();

//projectPublicRouter.get("/", optionalAuthMiddleware, projectController.getAllPublicProjects);
//projectPublicRouter.get("/:id", optionalAuthMiddleware, projectController.getPublicProjectById);

export default projectPublicRouter;
