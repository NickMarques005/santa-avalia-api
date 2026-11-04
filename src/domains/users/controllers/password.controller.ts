import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { UnauthorizedError } from "@utils/errors";
import { UpdatePasswordSchema } from "../dtos/request/password.dto";
import { passwordService } from "../services/password.service";

export const passwordController = {
  updatePassword: asyncHandler(async (req, res) => {
    const userId = req.user?.uid;

    if (!userId) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");
    const { newPassword } = UpdatePasswordSchema.parse(req.body);

    await passwordService.updatePassword(userId, newPassword);

    return handleSuccess({
      res,
      message: "Senha atualizada com sucesso.",
    });
  }),
};
