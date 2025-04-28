import { Router } from "express";
import { 
    deleteEvaluationController, 
    evaluateSpecificProjectController, 
    retrieveEvaluationsController, 
    updateEvaluationController 
} from "../../../controllers/evaluateController";

const router = Router();

router.post("/create", evaluateSpecificProjectController);
router.put("/update", updateEvaluationController);
router.delete("/remove", deleteEvaluationController);
router.get("/all", retrieveEvaluationsController);

export default router;