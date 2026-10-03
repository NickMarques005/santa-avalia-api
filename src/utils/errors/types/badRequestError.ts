import { HttpError } from "../base/httpError";

export class BadRequestError extends HttpError {
    constructor(message: string, code?: string, details?: unknown) {
        super(message, 400, code, details);
    }
};
