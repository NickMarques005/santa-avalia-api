import { HttpError } from "./base/httpError";
import { logError } from "./log/logError";

/** Campos inválidos de um ZodError no formato que o cliente consome (`data.fields`). */
export const zodIssuesToFields = (issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>) =>
  issues.map((issue) => ({ field: issue.path.map(String).join(".") || "root", message: issue.message }));

/**
 * Texto que pode ir ao usuário: só `HttpError` carrega mensagem escrita para ele.
 * Qualquer outro erro (TypeError, Mongoose, driver, SDK) vira `fallback` e o original vai para o log.
 */
export const userSafeMessage = (err: unknown, fallback: string): string => {
  if (err instanceof HttpError) return err.message;
  logError(err);
  return fallback;
};
