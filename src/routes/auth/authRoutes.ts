import { Router } from "express";
import { authController } from "../../controllers/auth";
import { 
    validateCreateUserMiddleware
} from "../../middlewares/authValidation.middleware";
import { isAuthenticatedMiddleware } from "../../middlewares/authenticateUser.middleware";

const authRouter = Router();

/** Cadastro e Verificação */
authRouter.post("/sign-up", validateCreateUserMiddleware, authController.signUp);
authRouter.get("/verify-account", authController.verifyAccount);
authRouter.post("/resend-verification", authController.resendVerification);

/** Login e Sessão */
authRouter.post("/check-account", authController.checkAccountBeforeSignIn);
authRouter.post("/session", authController.createSession);
authRouter.post("/sign-out", isAuthenticatedMiddleware, authController.signOut);

/** Single Sign-On (SSO) */
authRouter.post("/sso/sign-up", authController.ssoSignUp);
authRouter.post("/sso/sign-in", authController.ssoSignIn);

export default authRouter;
