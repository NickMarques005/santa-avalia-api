import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { adminSystemService } from "../services/adminSystem.service";

export const adminSystemController = {
  getHealth: asyncHandler(async (_req: Request, res: Response) => {
    return handleSuccess({ res, data: await adminSystemService.getHealth(), type: "system-health" });
  }),
};
