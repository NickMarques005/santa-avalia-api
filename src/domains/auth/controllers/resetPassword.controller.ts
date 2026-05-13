import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { resetPasswordService } from "../services";
import { ChangePasswordSchema, RequestResetSchema, ValidateTokenQuerySchema } from "../dtos/request/resetPassword.dto";

export const resetPasswordController = {
  requestReset: asyncHandler(async (req, res) => {
    const { email } = RequestResetSchema.parse(req.body);
    await resetPasswordService.requestReset(email);

    return handleSuccess({
      res,
      message: "E-mail de redefinição enviado com sucesso.",
    });
  }),

  validateToken: asyncHandler(async (req, res) => {
    const { token } = ValidateTokenQuerySchema.parse(req.query);
    await resetPasswordService.validateToken(token);

    return handleSuccess({
      res,
      message: "Token válido.",
    });
  }),

  changePassword: asyncHandler(async (req, res) => {
    const { token, newPassword } = ChangePasswordSchema.parse(req.body);
    await resetPasswordService.changePassword(token, newPassword);

    return handleSuccess({
      res,
      message: "Senha alterada com sucesso.",
    });
  }),
};
