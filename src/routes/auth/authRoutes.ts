import { Router } from "express";
import { 
    checkUserAccountBeforeSignInController, createUserSessionController, 
    resendUserAccountVerificationController, 
    signOutUserController, signUpUserController, singleSignOnSignInController, singleSignOnSignUpController, verifyUserAccountController } from "../../controllers/authController";
import { validateCreateUserMiddleware, validateLoginUserMiddleware } from "../../middlewares/authValidation";
import { isAuthenticatedMiddleware } from "../../middlewares/authenticateUser";

const authRouter = Router();

/** CADASTRO E VERIFICAÇÃO */

// Rota para Cadastro
authRouter.post("/sign-up-user", validateCreateUserMiddleware, signUpUserController);
// Rota para Verificação de Conta
authRouter.get("/verify-user-account", verifyUserAccountController);
// Rota para Reenviar a Verificação de Conta
authRouter.post("/resend-user-account-verification", resendUserAccountVerificationController);

/** LOGIN E SESSÕES */

// Rota para Checagem de Conta para Login                         
authRouter.post("/check-user-account",  checkUserAccountBeforeSignInController);
// Rota para Criação de Sessão do Usuário
authRouter.post("/create-user-session", createUserSessionController);
// Rota para Deslogar Conta do Usuário
authRouter.post("/sign-out-user", isAuthenticatedMiddleware, signOutUserController);
//Rota para Single-Sign-On de registro
authRouter.post("/single-sign-on/sign-up", singleSignOnSignUpController);
// Rota para Single-Sign-On de login
authRouter.post("/single-sign-on/login", singleSignOnSignInController);

export default authRouter;