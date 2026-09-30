import { HttpError } from "../base/httpError";

export class UnprocessableEntityError extends HttpError {
    constructor(message: string, code?: string, details?: unknown) {
        super(message, 422, code, details);
    }
};