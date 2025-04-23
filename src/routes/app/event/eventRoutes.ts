import { Router } from "express";
import { 
    createEventController, 
    deleteEventController, 
    retrieveEventsController, 
    updateEventController 
} from "../../../controllers/eventController";

const router = Router();

router.post("/create", createEventController);
router.put("/update", updateEventController);
router.delete("/remove", deleteEventController);
router.get("/all", retrieveEventsController);

export default router;