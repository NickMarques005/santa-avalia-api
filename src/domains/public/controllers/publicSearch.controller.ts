import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { PublicSearchQueryDto } from "../dtos/publicSearch.dto";
import { resolvePublicViewer } from "../helpers/publicViewer.helper";
import { searchPublicService } from "../services/publicSearch.service";

export const publicSearchController = {
  // GET /public/search?q=&limit= — eventos e projetos públicos (q ≥ 2 caracteres)
  search: asyncHandler(async (req: Request, res: Response) => {
    const query = PublicSearchQueryDto.parse(req.query);
    const data = await searchPublicService(query, resolvePublicViewer(req));
    return handleSuccess({ res, data, type: "public-search" });
  }),
};
