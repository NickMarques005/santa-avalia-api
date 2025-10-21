import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { Request, Response } from "express";
import { firebaseAuthService } from "@resources/firebase";
import { UnauthorizedError } from "@utils/errors";

export const customTokenController = {
  getCustomToken: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;

    if (!uid) throw new UnauthorizedError("Sessão expirada.");

    const customToken = await firebaseAuthService.customToken.generate(uid);

    return handleSuccess({
      res,
      message: "Token customizado gerado com sucesso.",
      data: { customToken },
    });
  }),
};
