import { Router } from "express";
import { 
    createFormController, 
    deleteSpecificFormController, 
    retrieveFormsController, 
    updateSpecificFormController 
} from "../../../controllers/formController";

const router = Router();

router.post("/create", createFormController);
router.put("/update", updateSpecificFormController);
router.delete("/remove", deleteSpecificFormController);
router.get("/all", retrieveFormsController);

export default router;