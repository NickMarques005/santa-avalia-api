import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleError, handleSuccess } from "@utils/handlers/response/responseHandler";
import { collaboratorService } from "../services/collaborator.service";

export const collaboratorController = {
  listCollaborators: asyncHandler(async (req: Request, res: Response) => {
    try {
      const userUid = req.user?.uid;

      const search = (req.query.search as string) || "";
      const page = Math.max(1, parseInt((req.query.page as string) || "1", 10));
      const limit = Math.min(100, Math.max(1, parseInt((req.query.limit as string) || "10", 10)));
      // CSV de ids (ex: `?excludeUserIds=id1,id2`) — o front manda os
      // memberIds do evento em questão pra tirar da busca quem já é membro,
      // ver useSearchCollaboratorsPaginated.api.ts.
      const excludeUserIds = ((req.query.excludeUserIds as string) || "")
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean);

      const result = await collaboratorService.listCollaborators({
        search,
        page,
        limit,
        excludeUid: userUid,
        excludeUserIds,
      });

      return handleSuccess({
        res,
        message: "Colaboradores listados com sucesso",
        data: result.users,
        meta: { page: result.page, limit: result.limit, total: result.total },
      });
    } catch (error: any) {
      const status = error.statusCode || 500;
      return handleError({ res, status, error: error.message || "Erro ao listar colaboradores" });
    }
  }),

  getSuggestedCollaborators: asyncHandler(async (req: Request, res: Response) => {
    try {
      const userUid = req.user?.uid;

      const page = Math.max(1, parseInt((req.query.page as string) || "1", 10));
      const limit = Math.min(50, Math.max(1, parseInt((req.query.limit as string) || "10", 10)));

      const result = await collaboratorService.getSuggestedCollaborators({ excludeUid: userUid, page, limit });

      return handleSuccess({
        res,
        message: "Sugestões de colaboradores",
        data: result.users,
        meta: { page: result.page, limit: result.limit, total: result.total },
      });
    } catch (error: any) {
      const status = error.statusCode || 500;
      return handleError({ res, status, error: error.message || "Erro ao buscar sugestões" });
    }
  }),
};