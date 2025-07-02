import { Router } from "express";
import { evaluationController } from "../controllers/evaluation.controller";

const router = Router();

router.post("/", evaluationController.createEvaluation);
router.put("/:id", evaluationController.updateEvaluation);
router.delete("/:id", evaluationController.deleteEvaluation);
router.get("/", evaluationController.retrieveAllEvaluations);
router.get("/:id", evaluationController.retrieveEvaluationById);

export default router;
