import { ErrorRequestHandler } from "express";
import { Error as MongooseError } from "mongoose";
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

  // Id inválido/ausente chegando cru numa query Mongoose (ex: rota
  // "/:id" resolvendo pra "undefined" por bug no client) — isso é erro de
  // requisição (400), não falha interna (500). Sem essa checagem, todo
  // service que não valida o id manualmente (`Types.ObjectId.isValid`)
  // vaza a mensagem técnica do Mongoose ("Cast to ObjectId failed for
  // value...") direto pro frontend.
  if (err instanceof MongooseError.CastError && err.kind === "ObjectId") {
    handleError({ res, status: 400, error: "Identificador inválido." });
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
