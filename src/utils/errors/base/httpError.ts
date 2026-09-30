export class HttpError extends Error {
    statusCode: number;
    code?: string;
    /** Dados estruturados opcionais que o controller devolve em `data` (ex.: lista de pendências de um 422). */
    details?: unknown;

    constructor(message: string, statusCode = 500, code?: string, details?: unknown) {
        super(message);
        this.statusCode = statusCode;
        this.code = code;
        this.details = details;
        this.name = this.constructor.name;
        Error.captureStackTrace(this, this.constructor);
    }
};