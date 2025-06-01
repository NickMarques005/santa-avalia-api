import { Request, Response } from "express";
import { asyncHandler } from "../../../utils/handlers/async/asyncHandler";

export const disciplineController = {
    /**
     * Cria uma nova disciplina dentro de um evento
     */
    createDiscipline: asyncHandler(async (req: Request, res: Response) => {
        
    }),

    /**
     * Atualiza uma disciplina existente
     */
    updateDiscipline: asyncHandler(async (req: Request, res: Response) => {
        
    }),

    /**
     * Deleta uma disciplina
     */
    deleteDiscipline: asyncHandler(async (req: Request, res: Response) => {
        
    }),

    /**
     * Lista todas as disciplinas de um evento
     */
    getAllDisciplines: asyncHandler(async (req: Request, res: Response) => {
        
    }),

    /**
     * Recupera uma disciplina específica
     */
    getDisciplineById: asyncHandler(async (req: Request, res: Response) => {
        
    }),
};
