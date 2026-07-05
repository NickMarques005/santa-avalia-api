import { Router } from "express";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import {
    signUpController,
    signInController,
    singleSignOnController,
    resetPasswordController,
    customTokenController,
    accountReactivationController,
} from "../controllers";
import { identifyCurrentUserSessionMiddleware } from "@middlewares/identifyCurrentUserSession.middleware";

const authRouter = Router();

/** Cadastro e Verificação */
authRouter.post("/sign-up", signUpController.signUp);
authRouter.get("/verify-account", signUpController.verifyAccount);
authRouter.post("/resend-verification", signUpController.resendVerification);

/** Login e Sessão */
authRouter.post("/check-account", signInController.checkAccountBeforeSignIn);
authRouter.post("/session", signInController.createSession);
authRouter.post("/sign-out", isAuthenticatedMiddleware, identifyCurrentUserSessionMiddleware, signInController.signOut);

/** Single Sign-On (SSO) */
authRouter.post("/sso/sign-up", singleSignOnController.ssoSignUp);
authRouter.post("/sso/sign-in", singleSignOnController.ssoSignIn);

/** Reset de Senha */
authRouter.post("/password/request-reset", resetPasswordController.requestReset);
authRouter.get("/password/validate-token", resetPasswordController.validateToken);
authRouter.post("/password/change", resetPasswordController.changePassword);

/** Reativação de Conta (inactive) */
authRouter.post("/reactivation/request-token", accountReactivationController.requestReactivationToken);
authRouter.post("/reactivation/confirm", accountReactivationController.confirmReactivationToken);

/** Custom Token */
authRouter.get("/token/custom", isAuthenticatedMiddleware, customTokenController.getCustomToken);

export default authRouter;
