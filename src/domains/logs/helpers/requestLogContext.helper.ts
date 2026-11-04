import type { Request } from "express";
import type { RecordLogInput } from "../services/appLog.service";

/** Quem fez e o que foi pedido, sem corpo nem cabeçalhos (nada sensível vai para o log). */
export const requestLogContext = (req: Request, status?: number): Pick<RecordLogInput, "actor" | "request"> => ({
    actor: req.user ? { uid: req.user.uid, email: req.user.email } : undefined,
    request: { method: req.method, path: (req.originalUrl ?? req.path ?? "").split("?")[0], status, ip: req.ip },
});
