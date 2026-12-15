import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { recordLog } from "@domains/logs/services/appLog.service";
import { requestLogContext } from "@domains/logs/helpers/requestLogContext.helper";
import { UpdateAccessPolicyDto } from "../dtos/accessPolicy.dto";
import { accessPolicyService } from "../services/accessPolicy.service";

export const accessPolicyController = {
  /** GET /api/admin/access-policy */
  get: asyncHandler(async (_req: Request, res: Response) => {
    const data = await accessPolicyService.getPolicy();
    return handleSuccess({ res, message: "Regras de acesso", data });
  }),

  /** PATCH /api/admin/access-policy — substitui a política inteira. */
  update: asyncHandler(async (req: Request, res: Response) => {
    const input = UpdateAccessPolicyDto.parse(req.body);
    const before = await accessPolicyService.getPolicy();
    const data = await accessPolicyService.updatePolicy(input, req.user?.uid ?? null);

    recordLog({
      level: "info",
      category: "admin",
      action: "admin.accessPolicy.update",
      message: "Regras de acesso atualizadas",
      ...requestLogContext(req, 200),
      details: { before, after: data },
    });

    return handleSuccess({ res, message: "Regras de acesso atualizadas.", data });
  }),

  /** GET /api/auth/access-policy — público (tela de login/cadastro). */
  getPublic: asyncHandler(async (_req: Request, res: Response) => {
    const data = await accessPolicyService.getPublicPolicy();
    return handleSuccess({ res, message: "Regras de acesso", data });
  }),
};
