import { Request, Response } from "express";
import { asyncHandler } from "../../utils/handlers/async/asyncHandler";
import { handleError, handleSuccess } from "../../utils/handlers/response/responseHandler";
import { verifyRole } from "../../utils/user/verifyRole";
import { authService } from "../../services/auth/auth.service";
import { BadRequestError } from "../../utils/errors";

export const authController = {
    /** ---------- Cadastro ---------- */
    signUp: asyncHandler(async (req: Request, res: Response) => {
        const { credentials } = req.body;

        if (!credentials?.name || !credentials?.email || !credentials?.password) {
            throw new BadRequestError("Nome, e-mail e senha são obrigatórios.");
        }

        if (!verifyRole(credentials.role)) {
            throw new BadRequestError("O tipo de papel do usuário é inválido.");
        }

        await authService.signUp.execute(credentials);
        return handleSuccess(res, 201, "Usuário registrado com sucesso.");
    }),

    verifyAccount: asyncHandler(async (req: Request, res: Response) => {
        const token = req.query.token as string;
        await authService.signUp.verifyAccount(token);
        return handleSuccess(res, 200, "Conta verificada com sucesso.");
    }),

    resendVerification: asyncHandler(async (req: Request, res: Response) => {
        const { email } = req.body;
        const result = await authService.signUp.resendAccountVerification(email);

        if (!result.canResend) {
            return handleError(res, 429, `Aguarde ${result.secondsLeft} segundos para reenviar o e-mail.`, {
                secondsLeft: result.secondsLeft,
            });
        }

        return handleSuccess(res, 200, "E-mail de verificação reenviado com sucesso.", {
            secondsLeft: result.secondsLeft,
        });
    }),

    /** ---------- Login e Sessão ---------- */
    checkAccountBeforeSignIn: asyncHandler(async (req: Request, res: Response) => {
        const { credentials } = req.body;

        await authService.login.checkBeforeSignIn(credentials.email, credentials.role);
        return handleSuccess(res, 200, "Conta checada com sucesso. Pode prosseguir com o login.");
    }),

    createSession: asyncHandler(async (req: Request, res: Response) => {
        const { idToken, sessionOnly } = req.body;

        if (!idToken || sessionOnly === undefined) {
            throw new BadRequestError("Token de autenticação e parâmetro de sessão são obrigatórios.");
        }

        const sessionParams = await authService.login.createSession(idToken, sessionOnly);

        res.cookie("__session", sessionParams?.sessionCookie, sessionParams?.options);

        return handleSuccess(res, 201, "Sessão criada com sucesso.");
    }),

    signOut: asyncHandler(async (req: Request, res: Response) => {
        res.clearCookie("__session", {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "strict",
            path: "/",
        });

        return handleSuccess(res, 200, "Logout realizado com sucesso.");
    }),

    /** ---------- Single Sign-On ---------- */
    ssoSignUp: asyncHandler(async (req: Request, res: Response) => {
        const { credentials, idToken, userRole } = req.body;

        const sessionParams = await authService.singleSignOn.executeSignUp({
            credentials,
            idToken,
            userRole,
        });

        res.cookie("__session", sessionParams.sessionCookie, sessionParams.options);

        return handleSuccess(res, 200, "Usuário autenticado com sucesso via SSO.");
    }),

    ssoSignIn: asyncHandler(async (req: Request, res: Response) => {
        const { credentials, idToken, userRole } = req.body;

        const sessionParams = await authService.singleSignOn.executeSignIn({
            credentials,
            idToken,
            userRole,
        });

        res.cookie("__session", sessionParams.sessionCookie, sessionParams.options);

        return handleSuccess(res, 200, "Usuário autenticado com sucesso via SSO.");
    }),
};
