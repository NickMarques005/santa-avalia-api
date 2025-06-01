import { Request, Response } from "express";
import { asyncHandler } from "../../utils/handlers/async/asyncHandler";
import { handleError, handleSuccess } from "../../utils/handlers/response/responseHandler";
import { userService } from "../../services/user/user.service";

export const userController = {
    /**
     * Retorna os dados do usuário autenticado com base no Session Cookie
     */
    getAuthenticatedUser: asyncHandler(async (req: Request, res: Response) => {
        const sessionCookie = req.cookies["__session"];

        try {
            const user = await userService.session.getUserFromSession(sessionCookie);

            return handleSuccess(
                res,
                200,
                "Usuário autenticado com sucesso!",
                user,
                "user"
            );
        } catch (error: any) {
            const status = error.statusCode || 401;
            console.error(error);

            return handleError(
                res,
                status,
                error.message || "Usuário não autenticado."
            );
        }
    }),
};
