import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { Request, Response } from "express";
import { providersService } from "../services/providers.service";
import { UnauthorizedError } from "@utils/errors";

export const providersController = {
  getLinkedProviders: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    const result = await providersService.getLinkedProviders(uid);

    return handleSuccess({
      res,
      message: "Providers vinculados obtidos com sucesso.",
      data: result,
    });
  }),

  linkProvider: asyncHandler(async (req: Request, res: Response) => {
    const { idToken } = req.body;
    const sessionUid = req.user?.uid;

    await providersService.linkProviderWithIdToken(sessionUid, idToken);

    return handleSuccess({
      res,
      message: "Provedor vinculado com sucesso.",
    });
  }),

  unlinkProvider: asyncHandler(async (req: Request, res: Response) => {
    const { providerId } = req.body;
    const sessionUid = req.user?.uid;

    await providersService.unlinkProvider(sessionUid, providerId);

    return handleSuccess({
      res,
      message: "Provedor desvinculado com sucesso.",
    });
  }),
};
