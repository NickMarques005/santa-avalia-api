import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { BadRequestError, UnauthorizedError } from "@utils/errors";
import { passwordService } from "../services/password.service";

export const passwordController = {
  updatePassword: asyncHandler(async (req, res) => {
    const userId = req.user?.uid;
    const { newPassword } = req.body;

    if (!userId) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");
    if (!newPassword) throw new BadRequestError("Nova senha não foi especificada.");

    await passwordService.updatePassword(userId, newPassword);

    return handleSuccess({
      res,
      message: "Senha atualizada com sucesso.",
    });
  }),
};
