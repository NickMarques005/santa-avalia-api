import type { RequestHandler } from "express";
import { recordLog } from "../services/appLog.service";
import { requestLogContext } from "../helpers/requestLogContext.helper";

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Trilha de auditoria das ações do administrador: toda escrita em `/admin/*` vira um registro (quem, o quê, resultado).
 * Erros 5xx não entram aqui — o tratador de erros já os registra com a stack.
 */
export const adminAuditMiddleware: RequestHandler = (req, res, next) => {
    if (!WRITE_METHODS.has(req.method)) return next();

    res.on("finish", () => {
        if (res.statusCode >= 500) return;
        const ok = res.statusCode < 400;
        const context = requestLogContext(req, res.statusCode);
        recordLog({
            level: ok ? "info" : "warn",
            category: "admin",
            action: ok ? "admin.write" : "admin.rejected",
            message: `${req.method} ${context.request?.path} → ${res.statusCode}`,
            ...context,
        });
    });
    next();
};
