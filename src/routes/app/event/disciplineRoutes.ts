import { Router } from "express";
import { disciplineController } from "../../../controllers/event/discipline/discipline.controller";

const router = Router({ mergeParams: true });

router.post("/", disciplineController.createDiscipline);
router.get("/", disciplineController.getAllDisciplines);
router.get("/:disciplineId", disciplineController.getDisciplineById);
router.put("/:disciplineId", disciplineController.updateDiscipline);
router.delete("/:disciplineId", disciplineController.deleteDiscipline);

export default router;
