import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { Request, Response } from "express";
import { userService } from "../services/user.service";

export const userController = {
  getAuthenticatedUser: asyncHandler(async (req: Request, res: Response) => {
    const sessionCookie = req.cookies["__session"];

    const user = await userService.session.getUserFromSession(sessionCookie);

    return handleSuccess({
      res,
      message: "Usuário autenticado com sucesso!",
      data: user,
      type: "user",
    });
  }),

  checkCurrentUserSession: asyncHandler(async (req: Request, res: Response) => {
    return handleSuccess({
      res,
      message: "Sessão autenticada",
    });
  }),
};

