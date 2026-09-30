import { HttpError } from "../base/httpError";

export class ConflictError extends HttpError {
    constructor(message: string = "Conflito de dados.", code?: string, details?: unknown) {
        super(message, 409, code, details);
    }
};