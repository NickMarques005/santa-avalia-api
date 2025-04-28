import { Request, Response, NextFunction } from "express";
import { firebaseAuthService } from "../resources/firebase";
import { handleError } from "../utils/handlers/response/responseHandler";
import { asyncHandler } from "../utils/handlers/async/asyncHandler";

export const isAuthenticatedMiddleware = asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
    try {
        const sessionCookie = req.cookies?.__session || req.cookies?.session || "";

        console.log(req.cookies);

        if (!sessionCookie) {
            return handleError(res, 401, "Sessão inválida ou expirada");
        }

        const decodedClaims = await firebaseAuthService.sessionCookies.verifySessionCookie(sessionCookie);
        console.log("Decoded Claims Auth Token: ", decodedClaims);
        req.user = decodedClaims;
        next();
    } catch (err) {

        console.error("Erro na verificação da autenticação: ", err);

        const error = err as { code?: string; message?: string };

        if (error.code === "auth/session-cookie-expired") {
            // Remove o cookie
            res.clearCookie("__session", {
                path: "/",
                httpOnly: true,
                secure: true,
                sameSite: "strict"
            });

            return handleError(res, 401, "Sessão expirada. Por favor, faça login novamente.");
        }

        return handleError(res, 401, "Sessão inválida ou expirada");
    }
});
