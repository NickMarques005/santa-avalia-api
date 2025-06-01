import { Request, Response } from "express";
import { asyncHandler } from "../../../utils/handlers/async/asyncHandler";

export const projectTemplateController = {
    /**
     * Cria um template de projeto
     */
    createTemplate: asyncHandler(async (req: Request, res: Response) => {
        
    }),

    /**
     * Lista todos os templates de projeto
     */
    getAllTemplates: asyncHandler(async (req: Request, res: Response) => {
        
    }),

    /**
     * Recupera um template específico
     */
    getTemplateById: asyncHandler(async (req: Request, res: Response) => {
        
    }),
};
