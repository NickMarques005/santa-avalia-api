export * from "./base/httpError";                   // Classe Http Error
export * from "./types/badRequestError";            // HTTP Status 400
export * from "./types/unauthorizedError";          // HTTP Status 401
export * from "./types/forbiddenError";             // HTTP Status 403
export * from "./types/notFoundError";              // HTTP Status 404
export * from "./types/conflictError";              // HTTP Status 409
export * from "./types/unprocessableEntityError"    // HTTP Status 422
export * from "./types/tooManyRequestsError"        // HTTP Status 429
export * from "./types/internalServerError";        // HTTP Status 500
export * from "./safeError";                        // Mensagem segura p/ o usuário e campos de validação