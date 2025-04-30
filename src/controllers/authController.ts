import { Request, Response } from "express";
import { handleError, handleSuccess } from "../utils/handlers/response/responseHandler";
import { asyncHandler } from "../utils/handlers/async/asyncHandler";
import { verifyRole } from "../utils/user/verifyRole";
import { authService } from "../services/auth/authService";

/*
    CONTROLLERS QUE ENVOLVEM CADASTRO
*/

export const signUpUserController = asyncHandler(async (req: Request, res: Response) => {
    try {
        const { credentials } = req.body;

        console.log("Credenciais do usuário para registro: ", credentials);

        if (!credentials?.name || !credentials?.email || !credentials?.password) {
            return handleError(res, 400, "Nome, e-mail e senha são obrigatórios");
        }

        if (!verifyRole(credentials.role)) {
            return handleError(res, 400, "O tipo de papel do usuário é inválido. Tente novamente.");
        }
        await authService.signUp.execute(credentials);  // Regra de negócio para registrar novo usuário
        return handleSuccess(res, 201, "Usuário registrado com sucesso!");
    } catch (error: any) {
        const status = error.statusCode || 500;
        console.error("Erro ao criar conta do usuário: ", error.message);
        return handleError(res, status, error.message);
    }
});

export const verifyUserAccountController = asyncHandler(async (req: Request, res: Response) => {
    try {
        const token = req.query.token as string;

        await authService.signUp.verifyAccount(token); // Regra de negócio para verificar a conta do usuário

        return handleSuccess(res, 201, "Conta verificada com sucesso!");
    } catch (error: any) {
        const status = error.statusCode || 500;
        console.error("Erro ao verificar conta do usuário: ", error.message);
        return handleError(res, status, error.message);
    }
});

export const resendUserAccountVerificationController = asyncHandler(async (req: Request, res: Response) => {
    try {
        const { email } = req.body;
        const result = await authService.signUp.resendAccountVerification(email);

        if (!result.canResend) {
            return handleError(res, 429, `Aguarde ${result.secondsLeft} segundos para reenviar o e-mail.`, {
                secondsLeft: result.secondsLeft
            });
        }

        let secondsLeft = 0;

        if (result.secondsLeft) {
            secondsLeft = result.secondsLeft;
        }

        return handleSuccess(res, 200, "E-mail de verificação reenviado com sucesso!", { secondsLeft });
    } catch (error: any) {
        const status = error.statusCode || 500;
        console.error("Erro ao reenviar verificação de conta: ", error.message);
        return handleError(res, status, error.message);
    }
});

/*
    CONTROLLERS QUE ENVOLVEM LOGIN E LOGOUT
*/

export const checkUserAccountBeforeSignInController = asyncHandler(async (req: Request, res: Response) => {
    try {
        const { credentials } = req.body;
        console.log("Credenciais do usuário para login: ", credentials);
        await authService.login.checkBeforeSignIn(credentials.email, credentials.role);
        return handleSuccess(res, 201, "Usuário checado com sucesso! Executar autenticação...");
    } catch (error: any) {
        const status = error.statusCode || 500;
        console.error("Erro ao checar conta do usuário antes do login: ", error.message);
        return handleError(res, status, error.message);
    }
});

export const createUserSessionController = asyncHandler(async (req: Request, res: Response) => {
    try {
        const { idToken, sessionOnly } = req.body;

        if (!idToken || sessionOnly === undefined) {
            return handleError(res, 400, "Token de autenticação e parâmetro de sessão são obrigatórios.");
        }

        const sessionParams = await authService.login.createSession(idToken, sessionOnly);

        // Envio do cookie de sessão na resposta
        res.cookie("__session", sessionParams?.sessionCookie, sessionParams?.options);

        return handleSuccess(res, 201, "Sessão iniciada com sucesso!");
    } catch (error: any) {
        const status = error.statusCode || 500;
        console.error("Erro ao criar sessão:", error);
        return handleError(res, status, error.message || "Erro ao iniciar sessão.");
    }
});

export const signOutUserController = asyncHandler(async (req: Request, res: Response) => {
    try {

        res.clearCookie("__session", {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "strict",
            path: "/"
        });

        console.log("Logout executado com sucesso!");

        return handleSuccess(res, 200, "Logout realizado com sucesso.");
    }
    catch (error: any) {
        const status = error.statusCode || 500;
        console.error("Erro ao deslogar da conta: ", error.message);
        return handleError(res, status, error.message);
    }
});

/*
    CONTROLLERS QUE ENVOLVEM SSO (SINGLE SIGN ON)
*/

export const singleSignOnSignUpController = asyncHandler(async (req: Request, res: Response) => {
    try {
        const { credentials, idToken, userRole } = req.body;

        const sessionParams = await authService.singleSignOn.executeSignUp({ credentials, idToken,userRole });
        // Envio do cookie de sessão na resposta
        res.cookie("__session", sessionParams?.sessionCookie, sessionParams?.options);

        return handleSuccess(res, 200, "Usuário autenticado com sucesso!");
    } catch (error: any) {
        const status = error.statusCode || 500;
        console.error(error);
        return handleError(res, status, error.message);
    }
});

export const singleSignOnSignInController = asyncHandler(async (req: Request, res: Response) => {
    try{
        const { credentials, idToken, userRole } = req.body;

        const sessionParams = await authService.singleSignOn.executeSignIn({ credentials, idToken,userRole });
        // Envio do cookie de sessão na resposta
        res.cookie("__session", sessionParams?.sessionCookie, sessionParams?.options);

        return handleSuccess(res, 200, "Usuário autenticado com sucesso!");
    }
    catch(error: any) {
        const status = error.statusCode || 500;
        console.error(error);
        return handleError(res, status, error.message);
    }
});