import { Request, Response, NextFunction } from "express";
import { handleError } from "../utils/handlers/response/responseHandler";
import { UserRoleType } from "../types/user/role.types";

/**
 * Middleware para checar se o usuário tem um papel permitido
 * @param allowedRoles - Array de papéis permitidos para a rota
 */
export const checkRoleMiddleware = (allowedRoles: UserRoleType[]) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = req.user;
    const role = user?.role as UserRoleType;

    console.log("Check User Role", user);

    if (!role || !allowedRoles.includes(role)) {
      handleError({
        res,
        status: 403,
        error: "Acesso negado. Permissão insuficiente.",
        code: "UNAUTHORIZED_ROLE",
      });
      return;
    }

    next();
  };
};
