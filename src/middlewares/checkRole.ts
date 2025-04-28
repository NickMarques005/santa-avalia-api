import { Request, Response, NextFunction } from "express";
import { handleError } from "../utils/handlers/response/responseHandler";
import { UserRoleType } from "../types/user/role";

/**
 * Middleware para checar se o usuário tem um papel permitido
 * @param allowedRoles - Array de papéis permitidos para a rota
 */
export const checkRoleMiddleware = (allowedRoles: UserRoleType[]) => {
    return (req: Request, res: Response, next: NextFunction) => {
        const user = req.user;
        const role = user?.role;

        console.log("Check User Role", user);

        if (!role || !allowedRoles.includes(role)) {
            return handleError(res, 403, "Acesso negado. Permissão insuficiente.");
        }

        next();
    };
};