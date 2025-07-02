import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { BadRequestError } from "@utils/errors";
import { signInService } from "../services/signIn.service";


export const signInController = {
    checkAccountBeforeSignIn: asyncHandler(async (req: Request, res: Response) => {
        const { credentials } = req.body;
        await signInService.checkBeforeSignIn(credentials.email, credentials.role);
        return handleSuccess(res, 200, "Conta checada com sucesso. Pode prosseguir com o login.");
    }),

    createSession: asyncHandler(async (req: Request, res: Response) => {
        const { idToken, sessionOnly } = req.body;

        if (!idToken || sessionOnly === undefined) {
            throw new BadRequestError("Token de autenticação e parâmetro de sessão são obrigatórios.");
        }

        const sessionParams = await signInService.createSession(idToken, sessionOnly);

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
}