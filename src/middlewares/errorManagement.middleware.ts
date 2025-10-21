import { ErrorRequestHandler } from "express";
import { HttpError } from "../utils/errors";
import { handleError } from "../utils/handlers/response/responseHandler";
import { logError } from "@utils/errors/log/logError";

export const errorManagementMiddleware: ErrorRequestHandler = (
  err,
  _req,
  res,
  _next
) => {
  logError(err, _req);  // Execução de log do erro no console

  if (err instanceof HttpError) {
    handleError({ res, status: err.statusCode, error: err.message });
    return;
  }

  if (err instanceof Error) {
    // não vazar mensagem técnica em produção? você pode colocar um fallback genérico se NODE_ENV === 'production'
    const msg = process.env.NODE_ENV === "production" ? "Houve um erro interno no servidor." : err.message;
    handleError({ res, status: 500, error: msg });
    return;
  }

  handleError({
    res,
    status: 500,
    error: "Houve um erro interno no servidor.",
  });
};
