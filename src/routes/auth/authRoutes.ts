import { Router } from "express";
import { signInUserController, signUpUserController } from "../../controllers/authController";
import { validateCreateUser, validateLoginUser } from "../../middlewares/authValidation";

const router = Router();

router.post("/sign-up-user", validateCreateUser, signUpUserController);
router.post("/sign-in-user", validateLoginUser, signInUserController);

export default router;