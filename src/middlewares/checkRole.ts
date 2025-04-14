import { Request, Response, NextFunction } from "express";
import { UserRole } from "../types/user/role";
import { handleError } from "../utils/handlers/response/responseHandler";

/**
 * Middleware para checar se o usuário tem um papel permitido
 * @param allowedRoles - Array de papéis permitidos para a rota
 */
export const checkRole = (allowedRoles: UserRole[]) => {
    return (req: Request, res: Response, next: NextFunction) => {
        const user = req.user;
        const role = user?.role;

        if (!role || !allowedRoles.includes(role)) {
            return handleError(res, 403, "Acesso negado. Permissão insuficiente.");
        }

        next();
    };
};