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
  BatchIdsSchema,
} from "../dtos/request/request.dto";

export const adminRequestController = {
  getRequestById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    try {
      const result = await adminRequestService.getRequestById(id);
      return handleSuccess({
        res,
        message: "Solicitação encontrada.",
        data: result,
        type: "request",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao buscar solicitação.",
      });
    }
  }),

  getPendingCount: asyncHandler(async (req: Request, res: Response) => {
    try {
      const pending = await adminRequestService.getPendingCount();
      return handleSuccess({
        res,
        message: "Contagem de solicitações não respondidas.",
        data: { pending },
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao buscar contagem de solicitações.",
      });
    }
  }),

  listRequests: asyncHandler(async (req: Request, res: Response) => {
    const query = ListRequestsQuerySchema.parse(req.query);

    console.log("Executando Query de listagem de solicitações:", query);
    try {
      const result = await adminRequestService.listRequests(query);
      return handleSuccess({
        res,
        message: "Solicitações listadas com sucesso.",
        data: result.requests,
        meta: result.meta,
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
    const adminUid = req.user?.uid ?? "";
    try {
      const result = await adminRequestService.approveRequest(id, adminUid);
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
    const adminUid = req.user?.uid ?? "";
    const { rejectionReason } = RejectRequestSchema.parse(req.body);
    try {
      const result = await adminRequestService.rejectRequest(
        id,
        adminUid,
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

  deleteRequest: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    try {
      await adminRequestService.removeRequest(id);
      return handleSuccess({
        res,
        message: "Solicitação removida com sucesso.",
        type: "request",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao remover solicitação.",
      });
    }
  }),

  approveManyRequests: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BatchIdsSchema.parse(req.body);
    const adminUid = req.user?.uid ?? "";
    try {
      const result = await adminRequestService.approveManyRequests(ids, adminUid);
      return handleSuccess({
        res,
        message: `${result.approvedCount} solicitação(ões) aprovada(s).`,
        data: result,
        type: "request",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao aprovar solicitações em lote.",
      });
    }
  }),

  deleteManyRequests: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BatchIdsSchema.parse(req.body);
    try {
      const result = await adminRequestService.removeManyRequests(ids);
      return handleSuccess({
        res,
        message: `${result.deletedCount} solicitação(ões) removida(s).`,
        data: result,
        type: "request",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao remover solicitações em lote.",
      });
    }
  }),
};
