import { Router } from "express";
import { disciplineController } from "../controllers/discipline.controller";
import { optionalAuthMiddleware } from "@middlewares/optionalAuth.middleware";

const disciplinePublicRouter = Router();

//disciplinePublicRouter.get("/", optionalAuthMiddleware, disciplineController.getAllPublicDisciplines);
//disciplinePublicRouter.get("/:id", optionalAuthMiddleware, disciplineController.getPublicDisciplineById);

export default disciplinePublicRouter;