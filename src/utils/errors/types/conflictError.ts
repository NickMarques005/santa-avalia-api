import { HttpError } from "../base/httpError";

export class ConflictError extends HttpError {
    constructor(message: string = "Conflito de dados.") {
        super(message, 409);
    }
};