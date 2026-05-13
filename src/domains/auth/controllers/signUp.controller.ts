import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleError, handleSuccess } from "@utils/handlers/response/responseHandler";
import { signUpService } from "../services/signUp.service";
import { ResendVerificationSchema, SignUpSchema } from "../dtos/request/signUp.dto";

export const signUpController = {
  signUp: asyncHandler(async (req: Request, res: Response) => {
    const { credentials } = SignUpSchema.parse(req.body);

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
    const { email } = ResendVerificationSchema.parse(req.body);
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
