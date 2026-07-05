import { HttpError } from "../base/httpError";

export class ForbiddenError extends HttpError {
    constructor(message: string = "Acesso proibido.", code?: string) {
        super(message, 403, code);
    }
};