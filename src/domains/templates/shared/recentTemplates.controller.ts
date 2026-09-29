import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { RecentTemplatesService } from "./recentTemplates.service";

const isAdmin = (req: Request) => req.user?.role === "administrador";

export const recentTemplatesController = {
  listRecentTemplates: asyncHandler(async (req: Request, res: Response) => {
    const limitRaw = Number(req.query.limit);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : undefined;

    const items = await RecentTemplatesService.listRecentTemplatesService({
      requesterId: req.user?.uid ?? null,
      isAdmin: isAdmin(req),
      limit,
    });

    return handleSuccess({ res, message: "Templates recentes listados", data: items, type: "recent-templates" });
  }),
};
