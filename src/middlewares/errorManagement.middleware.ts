import { ErrorRequestHandler } from "express";
import z, { ZodError } from "zod";
import { HttpError } from "../utils/errors";
import { handleError } from "../utils/handlers/response/responseHandler";
import { logError } from "@utils/errors/log/logError";

export const errorManagementMiddleware: ErrorRequestHandler = (
  err,
  _req,
  res,
  _next
) => {
  logError(err, _req);

  // Erros de validação zod
  if (err instanceof ZodError) {
    const errorMessages = err.issues
      .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
      .join("; ");

    handleError({
      res,
      status: 400,
      error: errorMessages || "Erro de validação",
    });
    return;
  }

  // Errors de http
  if (err instanceof HttpError) {
    handleError({ res, status: err.statusCode, error: err.message, code: err.code as any });
    return;
  }

  // Erros padrão
  if (err instanceof Error) {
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
