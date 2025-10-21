import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleError, handleSuccess } from "@utils/handlers/response/responseHandler";
import { BadRequestError } from "@utils/errors";
import { signUpService } from "../services/signUp.service";
import { UserCredentials } from "@app-types/user/credentials.types";
import { verifyRole } from "@utils/user/verifyRole";

export const signUpController = {
  signUp: asyncHandler(async (req: Request, res: Response) => {
    const { credentials }: { credentials: UserCredentials } = req.body;

    if (!credentials.name || !credentials.username || !credentials.email || !credentials.password) {
      throw new BadRequestError("Nome, nome de usuário, e-mail e senha são obrigatórios.");
    }

    if (!verifyRole(credentials.role)) {
      throw new BadRequestError("O tipo de papel do usuário é inválido.");
    }

    await signUpService.execute(credentials);

    return handleSuccess({
      res,
      status: 201,
      message: "Usuário registrado com sucesso.",
    });
  }),

  verifyAccount: asyncHandler(async (req: Request, res: Response) => {
    const token = req.query.token as string;
    await signUpService.verifyAccount(token);

    return handleSuccess({
      res,
      message: "Conta verificada com sucesso.",
    });
  }),

  resendVerification: asyncHandler(async (req: Request, res: Response) => {
    const { email } = req.body;
    const result = await signUpService.resendAccountVerification(email);

    if (!result.canResend) {
      return handleError({
        res,
        status: 429,
        error: `Aguarde ${result.secondsLeft} segundos para reenviar o e-mail.`,
        data: { secondsLeft: result.secondsLeft },
        code: "TOO_MANY_REQUESTS",
      });
    }

    return handleSuccess({
      res,
      message: "E-mail de verificação reenviado com sucesso.",
      data: { secondsLeft: result.secondsLeft },
    });
  }),
};
