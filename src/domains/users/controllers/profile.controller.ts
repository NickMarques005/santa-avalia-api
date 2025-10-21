import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { UnauthorizedError } from "@utils/errors";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { profileService } from "../services/profile.service";
import { RequestUpdateProfileDto } from "../types/dtos/request/profile.dto";

export const profileController = {
  updateProfile: asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user?.uid;
    const valuesToUpdate: RequestUpdateProfileDto = req.body;

    if (!userId) {
      throw new UnauthorizedError("Você não tem permissão para fazer essa ação. Faça login novamente.");
    }

    const updatedValues = await profileService.updateProfile(userId, valuesToUpdate);

    return handleSuccess({
      res,
      message: "Suas informações de perfil foram atualizadas.",
      data: updatedValues,
    });
  }),

  deleteProfilePicture: asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user?.uid;
    if (!userId) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    const result = await profileService.deleteProfilePicture(userId);

    return handleSuccess({
      res,
      message: "Imagem de perfil removida com sucesso.",
      data: result,
    });
  }),

  getPublicProfile: asyncHandler(async (req: Request, res: Response) => {
    const { username } = req.params;
    const profile = await profileService.getPublicProfile(username);

    return handleSuccess({
      res,
      message: "Perfil encontrado com sucesso.",
      data: profile,
    });
  }),
};

