import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleError, handleSuccess } from "@utils/handlers/response/responseHandler";
import { verifyRole } from "@utils/user/verifyRole";
import { BadRequestError } from "@utils/errors";
import { signUpService } from "../services/signUp.service";


export const signUpController = {
    signUp: asyncHandler(async (req: Request, res: Response) => {
        const { credentials } = req.body;

        if (!credentials?.name || !credentials?.email || !credentials?.password) {
            throw new BadRequestError("Nome, e-mail e senha são obrigatórios.");
        }

        if (!verifyRole(credentials.role)) {
            throw new BadRequestError("O tipo de papel do usuário é inválido.");
        }

        await signUpService.execute(credentials);
        return handleSuccess(res, 201, "Usuário registrado com sucesso.");
    }),

    verifyAccount: asyncHandler(async (req: Request, res: Response) => {
        const token = req.query.token as string;
        await signUpService.verifyAccount(token);
        return handleSuccess(res, 200, "Conta verificada com sucesso.");
    }),

    resendVerification: asyncHandler(async (req: Request, res: Response) => {
        const { email } = req.body;
        const result = await signUpService.resendAccountVerification(email);

        if (!result.canResend) {
            return handleError(res, 429, `Aguarde ${result.secondsLeft} segundos para reenviar o e-mail.`, {
                secondsLeft: result.secondsLeft,
            });
        }

        return handleSuccess(res, 200, "E-mail de verificação reenviado com sucesso.", {
            secondsLeft: result.secondsLeft,
        });
    }),
}