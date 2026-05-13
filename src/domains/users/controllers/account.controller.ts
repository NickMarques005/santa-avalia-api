import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { UnauthorizedError } from "@utils/errors";
import { accountService } from "../services/account.service";
import { UpdateUsernameSchema } from "../dtos/request/account.dto";
import { ResponseUpdateUsernameDto } from "../dtos/response/account.dto";

export const accountController = {
  updateUsername: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    if (!uid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    const { username } = UpdateUsernameSchema.parse(req.body);

    const updatedUsername = await accountService.updateUsername(uid, username);

    const response: ResponseUpdateUsernameDto = {
      username: updatedUsername,
    };

    return handleSuccess({
      res,
      message: "Username atualizado com sucesso.",
      data: response,
    });
  }),

  delete: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    if (!uid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    await accountService.delete(uid);

    return handleSuccess({
      res,
      message: "Conta excluída com sucesso.",
    });
  }),
};
