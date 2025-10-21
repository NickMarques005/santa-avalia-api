import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleError,
  handleSuccess,
} from "@utils/handlers/response/responseHandler";
import { Request, Response } from "express";
import { userService } from "../services/user.service";

export const userController = {
  getAuthenticatedUser: asyncHandler(async (req: Request, res: Response) => {
    const sessionCookie = req.cookies["__session"];

    try {
      const user = await userService.session.getUserFromSession(sessionCookie);

      return handleSuccess({
        res,
        message: "Usuário autenticado com sucesso!",
        data: user,
        type: "user",
      });
    } catch (error: any) {
      const status = error.statusCode || 401;
      console.error(error);

      return handleError({
        res,
        status,
        error: error.message || "Usuário não autenticado.",
      });
    }
  }),

  checkCurrentUserSession: asyncHandler(async (req: Request, res: Response) => {
    return handleSuccess({
      res,
      message: "Sessão autenticada",
    });
  }),
};

