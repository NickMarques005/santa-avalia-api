import { ErrorRequestHandler } from "express";
import { HttpError } from "../utils/errors";
import { handleError } from "../utils/handlers/response/responseHandler";

export const errorManagementMiddleware: ErrorRequestHandler = (err, _req, res, _next) => {
    console.error("Erro capturado: ", err);

    if(err instanceof HttpError){
        handleError(res, err.statusCode, err.message);
        return;
    }

    if(err instanceof Error){
        handleError(res, 500, err.message);
        return;
    }

    handleError(res, 500, "Houve um erro interno no servidor.");
}