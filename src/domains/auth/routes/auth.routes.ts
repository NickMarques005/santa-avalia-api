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
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import { authRateLimitMiddleware, apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { publicCacheMiddleware } from "@middlewares/publicCache.middleware";
import { accessPolicyController } from "@domains/accessPolicy/controllers/accessPolicy.controller";

const authRouter = Router();

/** Regras de acesso públicas (domínios institucionais + cargos que exigem), para as telas de login/cadastro */
authRouter.get("/access-policy", authRateLimitMiddleware, publicCacheMiddleware, accessPolicyController.getPublic);

/** Cadastro e Verificação (AUTH — pré-login, chave = IP) */
authRouter.post("/sign-up", authRateLimitMiddleware, signUpController.signUp);
authRouter.get("/verify-account", authRateLimitMiddleware, signUpController.verifyAccount);
authRouter.post("/verify-account", authRateLimitMiddleware, signUpController.verifyAccountWithPassword);
authRouter.post("/resend-verification", authRateLimitMiddleware, signUpController.resendVerification);

/** Login e Sessão (AUTH — pré-login, chave = IP) */
authRouter.post("/check-account", authRateLimitMiddleware, signInController.checkAccountBeforeSignIn);
authRouter.post("/session", authRateLimitMiddleware, signInController.createSession);

/** Sign-out ocorre pós-login (usuário já autenticado) — categoria ESCRITA, chave = userId */
authRouter.post("/sign-out", isAuthenticatedMiddleware, apiRateLimitMiddleware, signInController.signOut);

/** Single Sign-On (AUTH — pré-login, chave = IP) */
authRouter.post("/sso/sign-up", authRateLimitMiddleware, singleSignOnController.ssoSignUp);
authRouter.post("/sso/sign-in", authRateLimitMiddleware, singleSignOnController.ssoSignIn);

/** Reset de Senha (AUTH — pré-login, chave = IP) */
authRouter.post("/password/request-reset", authRateLimitMiddleware, resetPasswordController.requestReset);
authRouter.get("/password/validate-token", authRateLimitMiddleware, resetPasswordController.validateToken);
authRouter.post("/password/change", authRateLimitMiddleware, resetPasswordController.changePassword);

/** Reativação de Conta (AUTH — pré-login, mesmo espírito do reset de senha, chave = IP) */
authRouter.post("/reactivation/request-token", authRateLimitMiddleware, accountReactivationController.requestReactivationToken);
authRouter.post("/reactivation/confirm", authRateLimitMiddleware, accountReactivationController.confirmReactivationToken);

/** Custom Token ocorre pós-login (usuário já autenticado) — categoria LEITURA, chave = userId */
authRouter.get("/token/custom", isAuthenticatedMiddleware, requireActiveAccountMiddleware, apiRateLimitMiddleware, customTokenController.getCustomToken);

export default authRouter;
