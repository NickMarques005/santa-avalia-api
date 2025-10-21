import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { BadRequestError, UnauthorizedError } from "@utils/errors";
import { accountService } from "../services/account.service";
import { RequestUpdateUsernameDto } from "../types/dtos/request/account.dto";
import { ResponseUpdateUsernameDto } from "../types/dtos/response/account.dto";

export const accountController = {
  updateUsername: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    const { username }: RequestUpdateUsernameDto = req.body;

    if (!uid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");
    if (!username) throw new BadRequestError("Novo username não enviado.");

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

