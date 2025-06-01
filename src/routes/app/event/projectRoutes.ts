import { Router } from "express";
import { projectController } from "../../../controllers/event/project/project.controller";

const router = Router({ mergeParams: true });

router.post("/", projectController.createProject);
router.get("/", projectController.getAllProjects);
router.get("/:projectId", projectController.getProjectById);
router.put("/:projectId", projectController.updateProject);
router.patch("/:projectId/publish", projectController.publishProject);
router.patch("/:projectId/archive", projectController.archiveProject);
router.delete("/:projectId", projectController.deleteProject);
router.post("/:projectId/link-discipline/:disciplineId", projectController.linkDiscipline);

export default router;
