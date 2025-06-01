import { Request, Response } from "express";
import { asyncHandler } from "../../../utils/handlers/async/asyncHandler";

export const projectController = {
    /**
     * Cria um novo projeto dentro de um evento
     */
    createProject: asyncHandler(async (req: Request, res: Response) => {
        
    }),

    /**
     * Atualiza um projeto existente
     */
    updateProject: asyncHandler(async (req: Request, res: Response) => {
        
    }),

    /**
     * Deleta um projeto
     */
    deleteProject: asyncHandler(async (req: Request, res: Response) => {
        
    }),

    /**
     * Publica um projeto (retira do modo rascunho)
     */
    publishProject: asyncHandler(async (req: Request, res: Response) => {
        
    }),

    /**
     * Arquiva um projeto
     */
    archiveProject: asyncHandler(async (req: Request, res: Response) => {
        
    }),

    /**
     * Lista todos os projetos de um evento
     */
    getAllProjects: asyncHandler(async (req: Request, res: Response) => {
        
    }),

    /**
     * Recupera um projeto específico
     */
    getProjectById: asyncHandler(async (req: Request, res: Response) => {
        
    }),

    /**
     * Faz o vínculo de uma disciplina ao projeto
     */
    linkDiscipline: asyncHandler(async (req: Request, res: Response) => {
        
    }),
};
