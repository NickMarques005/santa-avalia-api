import { Request, Response, NextFunction } from "express";
import { validationResult, ValidationChain } from "express-validator";
import { handleError } from "../handlers/response/responseHandler";

/**
 * Middleware para aplicar validações do express-validator em requisições.
 *
 * Executa uma lista de validações e, caso encontre erros, responde com status 400
 * e uma mensagem formatada. Caso contrário, prossegue com `next()`.
 *
 * @param validations Array de validações do express-validator
 * @returns Middleware do Express
 */

export const createValidator = (validations: ValidationChain[]) => {
    return async (req: Request, res: Response, next: NextFunction) => {
        // Executa todas as validações sequencialmente
        for (let validation of validations) {
            await validation.run(req);
        }

        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            const extractedErrors = errors.array().map(err => err.msg);
            const errorMessage = extractedErrors.join(" | ");
            handleError(res, 400, errorMessage);
            return;
        }

       // Nenhum erro encontrado, continua para o próximo middleware ou controller
        next();
    };
};