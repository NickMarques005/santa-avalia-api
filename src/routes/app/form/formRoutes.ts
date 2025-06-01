import { Router } from "express";
import { formController } from "../../../controllers/form";

const router = Router();

router.post("/", formController.createForm);
router.put("/:id", formController.updateForm);
router.delete("/:id", formController.deleteForm);
router.get("/", formController.retrieveAllForms);
router.get("/:id", formController.retrieveFormById);

export default router;