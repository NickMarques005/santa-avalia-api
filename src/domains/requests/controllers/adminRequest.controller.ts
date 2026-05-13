import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleError,
  handleSuccess,
} from "@utils/handlers/response/responseHandler";
import { adminRequestService } from "../services/adminRequest.service";
import {
  ListRequestsQuerySchema,
  RejectRequestSchema,
} from "../dtos/request/request.dto";

export const adminRequestController = {
  listRequests: asyncHandler(async (req: Request, res: Response) => {
    const query = ListRequestsQuerySchema.parse(req.query);
    try {
      const result = await adminRequestService.listRequests(query);
      return handleSuccess({
        res,
        message: "Solicitações listadas com sucesso.",
        data: result,
        type: "requests",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao listar solicitações.",
      });
    }
  }),

  approveRequest: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const adminId = req.user?.uid ?? "";
    try {
      const result = await adminRequestService.approveRequest(id, adminId);
      return handleSuccess({
        res,
        message: "Solicitação aprovada com sucesso.",
        data: result,
        type: "request",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao aprovar solicitação.",
      });
    }
  }),

  rejectRequest: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const adminId = req.user?.uid ?? "";
    const { rejectionReason } = RejectRequestSchema.parse(req.body);
    try {
      const result = await adminRequestService.rejectRequest(
        id,
        adminId,
        rejectionReason,
      );
      return handleSuccess({
        res,
        message: "Solicitação rejeitada.",
        data: result,
        type: "request",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao rejeitar solicitação.",
      });
    }
  }),
};
