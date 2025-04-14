import { Response } from "express";

export const handleError = (
    res: Response,
    status: number = 500,
    error = "Erro desconhecido",
    data?: any
) => {
    return res.status(status).json({
        success: false,
        error: `(${status}) ${status === 500 ? "Erro interno no servidor" : "Houve um erro"} - ${error}`,
        ...(data ? { data } : {})
    });
};

export const handleSuccess = (
    res: Response,
    status: number = 200,
    message: string | null = null,
    data?: any,
    type?: string
) => {
    return res.status(status).json({
        success: true,
        message,
        data,
        type
    });
};