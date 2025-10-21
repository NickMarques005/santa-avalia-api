import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { resetPasswordService } from "../services";

export const resetPasswordController = {
  requestReset: asyncHandler(async (req, res) => {
    const { email } = req.body;
    await resetPasswordService.requestReset(email);

    return handleSuccess({
      res,
      message: "E-mail de redefinição enviado com sucesso.",
    });
  }),

  validateToken: asyncHandler(async (req, res) => {
    const token = req.query.token as string;
    await resetPasswordService.validateToken(token);

    return handleSuccess({
      res,
      message: "Token válido.",
    });
  }),

  changePassword: asyncHandler(async (req, res) => {
    const { token, newPassword } = req.body;
    await resetPasswordService.changePassword(token, newPassword);

    return handleSuccess({
      res,
      message: "Senha alterada com sucesso.",
    });
  }),
};
