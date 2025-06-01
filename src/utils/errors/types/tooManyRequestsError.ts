import { HttpError } from "../base/httpError";

export class TooManyRequestsError extends HttpError {
    constructor(message: string) {
        super(message, 429);
    }
}