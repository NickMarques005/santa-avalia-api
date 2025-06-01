import { Request, Response } from "express";
import { asyncHandler } from "../../../utils/handlers/async/asyncHandler";

export const disciplineTemplateController = {
    /**
     * Cria um template de disciplina
     */
    createTemplate: asyncHandler(async (req: Request, res: Response) => {
        
    }),

    /**
     * Lista todos os templates de disciplina
     */
    getAllTemplates: asyncHandler(async (req: Request, res: Response) => {
        
    }),

    /**
     * Recupera um template específico
     */
    getTemplateById: asyncHandler(async (req: Request, res: Response) => {
        
    }),
};
