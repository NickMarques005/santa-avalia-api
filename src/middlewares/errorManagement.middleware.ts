import { ErrorRequestHandler } from "express";
import { Error as MongooseError } from "mongoose";
import { ZodError } from "zod";
import { HttpError, zodIssuesToFields } from "../utils/errors";
import { handleError } from "../utils/handlers/response/responseHandler";
import { logError } from "@utils/errors/log/logError";
import { recordErrorLog } from "@domains/logs/services/appLog.service";
import { requestLogContext } from "@domains/logs/helpers/requestLogContext.helper";

// Fonte única do texto que chega ao cliente. Só `HttpError` (mensagem escrita para o usuário) e as
// mensagens fixas abaixo saem daqui; qualquer outro erro vai inteiro para o log (`logError`) e o
// cliente recebe o texto genérico — em QUALQUER ambiente, nunca `err.message`.
const INTERNAL_ERROR_MESSAGE = "Houve um erro interno no servidor.";

// Erros do body-parser (`express.json()`): carregam `type` e `statusCode` 4xx.
const BODY_PARSER_MESSAGES: Record<string, string> = {
  "entity.parse.failed": "O corpo da requisição não é um JSON válido.",
  "entity.too.large": "O corpo da requisição excede o tamanho permitido.",
};

const isBodyParserError = (err: unknown): err is { statusCode: number; type: string } =>
  typeof err === "object" &&
  err !== null &&
  typeof (err as { type?: unknown }).type === "string" &&
  typeof (err as { statusCode?: unknown }).statusCode === "number" &&
  (err as { statusCode: number }).statusCode >= 400 &&
  (err as { statusCode: number }).statusCode < 500;

// Violação de índice unique do MongoDB (driver nativo, sem classe própria no Mongoose).
const isDuplicateKeyError = (err: unknown): boolean =>
  typeof err === "object" && err !== null && (err as { code?: unknown }).code === 11000;

export const errorManagementMiddleware: ErrorRequestHandler = (
  err,
  req,
  res,
  _next
) => {
  logError(err, req);

  // Erros de validação zod: a mensagem é genérica; o detalhe por campo vai em `data.fields`.
  if (err instanceof ZodError) {
    handleError({
      res,
      status: 400,
      error: "Os dados enviados são inválidos. Revise os campos e tente novamente.",
      code: "VALIDATION_ERROR",
      data: { fields: zodIssuesToFields(err.issues) },
    });
    return;
  }

  // Errors de http
  if (err instanceof HttpError) {
    if (err.statusCode >= 500) {
      recordErrorLog(err, { category: "http", action: `http.${err.statusCode}`, ...requestLogContext(req, err.statusCode) });
    }
    // `details` é o que o cliente precisa para reagir ao código (ex.: `maxScore`, `questionIds`, `status`) — vai em `data`.
    handleError({
      res,
      status: err.statusCode,
      error: err.message,
      code: err.code as any,
      ...(err.details !== undefined && err.details !== null ? { data: err.details as any } : {}),
    });
    return;
  }

  // JSON malformado ou corpo grande demais: erro do cliente (4xx), não falha interna.
  if (isBodyParserError(err)) {
    handleError({
      res,
      status: err.statusCode,
      error: BODY_PARSER_MESSAGES[err.type] ?? "Requisição inválida.",
    });
    return;
  }

  // Valor inválido chegando cru numa query Mongoose (ex: rota "/:id" resolvendo pra "undefined"
  // por bug no client) — erro de requisição (400), não falha interna (500). Sem essa checagem, todo
  // service que não valida o id manualmente vazaria o "Cast to ObjectId failed..." do Mongoose.
  if (err instanceof MongooseError.CastError) {
    handleError({
      res,
      status: 400,
      error: err.kind === "ObjectId" ? "Identificador inválido." : "Um dos valores informados é inválido.",
    });
    return;
  }

  // Schema do Mongoose rejeitou o documento (valor fora do enum, campo obrigatório ausente...).
  if (err instanceof MongooseError.ValidationError) {
    handleError({ res, status: 400, error: "Os dados enviados são inválidos." });
    return;
  }

  // Violação de unique que o service não tratou.
  if (isDuplicateKeyError(err)) {
    handleError({ res, status: 409, error: "Já existe um registro com esses dados." });
    return;
  }

  // Qualquer outro erro (TypeError, falha de driver/SDK, `throw` de string/objeto...) é falha interna.
  recordErrorLog(err, { category: "http", action: "http.500", ...requestLogContext(req, 500) });
  handleError({ res, status: 500, error: INTERNAL_ERROR_MESSAGE });
};
