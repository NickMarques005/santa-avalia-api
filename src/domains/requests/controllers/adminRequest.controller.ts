import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { adminRequestService } from "../services/adminRequest.service";
import {
  ListRequestsQuerySchema,
  RejectRequestSchema,
  BatchIdsSchema,
} from "../dtos/request/request.dto";

export const adminRequestController = {
  getRequestById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const result = await adminRequestService.getRequestById(id);
    return handleSuccess({
      res,
      message: "Solicitação encontrada.",
      data: result,
      type: "request",
    });
  }),

  getPendingCount: asyncHandler(async (req: Request, res: Response) => {
    const pending = await adminRequestService.getPendingCount();
    return handleSuccess({
      res,
      message: "Contagem de solicitações não respondidas.",
      data: { pending },
    });
  }),

  listRequests: asyncHandler(async (req: Request, res: Response) => {
    const query = ListRequestsQuerySchema.parse(req.query);

    console.log("Executando Query de listagem de solicitações:", query);
    const result = await adminRequestService.listRequests(query);
    return handleSuccess({
      res,
      message: "Solicitações listadas com sucesso.",
      data: result.requests,
      meta: result.meta,
      type: "requests",
    });
  }),

  approveRequest: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const adminUid = req.user?.uid ?? "";
    const result = await adminRequestService.approveRequest(id, adminUid);
    return handleSuccess({
      res,
      message: "Solicitação aprovada com sucesso.",
      data: result,
      type: "request",
    });
  }),

  rejectRequest: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const adminUid = req.user?.uid ?? "";
    const { rejectionReason } = RejectRequestSchema.parse(req.body);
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
  }),

  deleteRequest: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    await adminRequestService.removeRequest(id);
    return handleSuccess({
      res,
      message: "Solicitação removida com sucesso.",
      type: "request",
    });
  }),

  approveManyRequests: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BatchIdsSchema.parse(req.body);
    const adminUid = req.user?.uid ?? "";
    const result = await adminRequestService.approveManyRequests(ids, adminUid);
    return handleSuccess({
      res,
      message: `${result.approvedCount} solicitação(ões) aprovada(s).`,
      data: result,
      type: "request",
    });
  }),

  deleteManyRequests: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BatchIdsSchema.parse(req.body);
    const result = await adminRequestService.removeManyRequests(ids);
    return handleSuccess({
      res,
      message: `${result.deletedCount} solicitação(ões) removida(s).`,
      data: result,
      type: "request",
    });
  }),
};
