import { Request, Response } from "express";
import { handleError, handleSuccess } from "../utils/handlers/response/responseHandler";
import { asyncHandler } from "../utils/handlers/async/asyncHandler";
import { verifyRole } from "../utils/user/verifyRole";
import { authService } from "../services/auth/authService";

export const signInUserController = asyncHandler(async (req: Request, res: Response) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return handleError(res, 400, "E-mail e senha são obrigatórios.");
    }

    // TODO: lógica de login

    return handleSuccess(res, 200, "Login realizado com sucesso!", {}, "user");
});

export const signUpUserController = asyncHandler(async (req: Request, res: Response) => {
    const { credentials } = req.body;

    console.log("Credenciais do usuário para registro: ", credentials);

    if (!credentials?.name || !credentials?.email || !credentials?.password) {
        return handleError(res, 400, "Nome, e-mail e senha são obrigatórios");
    }

    if (!verifyRole(credentials.role)) {
        return handleError(res, 400, "O tipo de papel do usuário é inválido. Tente novamente.");
    }

    try {
        const newUser = await authService.signUpUser(credentials);  // Regra de negócio para registrar novo usuário
        return handleSuccess(res, 201, "Usuário registrado com sucesso!", newUser, "user");
    } catch (error: any) {
        const status = error.statusCode || 500;
        console.error(error);
        return handleError(res, status, error.message);
    }
});

export const singleSignOnController = asyncHandler(async (req: Request, res: Response) => {
    const { role } = req.body;

    // TODO: lógica de single sign on

    return handleSuccess(res, 201, "Usuário logado");
});

export const verifyAccountUserController = asyncHandler(async (req: Request, res: Response) => {
    const { } = req.body;

    return handleSuccess(res, 201, "Conta verificada com sucesso!");
});

export const signOutUserController = asyncHandler(async (req: Request, res: Response) => {

});