import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { SearchQueryDto } from "../dtos/search.dto";
import { searchService } from "../services/search.service";

export const searchController = {
  // GET /search?q=&types=&limit= — o que o usuário logado pode acessar (q ≥ 2 caracteres)
  search: asyncHandler(async (req: Request, res: Response) => {
    const query = SearchQueryDto.parse(req.query);
    const data = await searchService(req.user!.uid, query);
    return handleSuccess({ res, data, type: "search" });
  }),
};
