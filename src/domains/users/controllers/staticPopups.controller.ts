import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { Request, Response } from "express";
import { userService } from "../services/user.service";

export const staticPopupsController = {
  completeWelcome: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    await userService.staticPopups.completeWelcome(uid);

    return handleSuccess({
      res,
      message: "Onboarding de boas-vindas concluído.",
    });
  }),
};
