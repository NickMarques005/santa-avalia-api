import { Request, Response } from "express";
import { asyncHandler } from "../../utils/handlers/async/asyncHandler";

export const eventController = {
    /**
     * Cria um novo evento
     */
    createEvent: asyncHandler(async (req: Request, res: Response) => {
        
    }),

    /**
     * Atualiza um evento existente
     */
    updateEvent: asyncHandler(async (req: Request, res: Response) => {
        
    }),

    /**
     * Deleta um evento
     */
    deleteEvent: asyncHandler(async (req: Request, res: Response) => {
        
    }),

    /**
     * Lista todos os eventos
     */
    retrieveAllEvents: asyncHandler(async (req: Request, res: Response) => {
        
    }),

    /**
     * Recupera um evento específico por ID
     */
    retrieveEventById: asyncHandler(async (req: Request, res: Response) => {
        
    }),
};
