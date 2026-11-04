import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { UnauthorizedError } from "@utils/errors";
import { userRequestService } from "../services/userRequest.service";
import {
  CreateRoleChangeRequestSchema,
  RequestAccountValidationSchema,
  CreateProjectEvaluationRequestSchema,
} from "../dtos/request/request.dto";

export const userRequestController = {
  createRoleChangeRequest: asyncHandler(async (req: Request, res: Response) => {
    const requesterUid = req.user?.uid;
    if (!requesterUid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    const payload = CreateRoleChangeRequestSchema.parse(req.body);
    const result = await userRequestService.createRoleChangeRequest(requesterUid, payload);
    return handleSuccess({
      res,
      status: 201,
      message: "Solicitação enviada com sucesso.",
      data: result,
      type: "request",
    });
  }),

  requestAccountValidation: asyncHandler(async (req: Request, res: Response) => {
    const requesterUid = req.user?.uid;
    if (!requesterUid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    const payload = RequestAccountValidationSchema.parse(req.body);
    const result = await userRequestService.createAccountValidationRequest(
      requesterUid,
      payload,
    );
    return handleSuccess({
      res,
      status: 201,
      message: "Solicitação de validação enviada com sucesso.",
      data: result,
      type: "request",
    });
  }),

  createProjectEvaluationRequest: asyncHandler(async (req: Request, res: Response) => {
    const requesterUid = req.user?.uid;
    if (!requesterUid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    const payload = CreateProjectEvaluationRequestSchema.parse(req.body);
    const result = await userRequestService.createProjectEvaluationRequest(
      requesterUid,
      payload,
    );
    return handleSuccess({
      res,
      status: 201,
      message: "Solicitação de avaliação de projeto enviada com sucesso.",
      data: result,
      type: "request",
    });
  }),

  getMyPendingCount: asyncHandler(async (req: Request, res: Response) => {
    const requesterUid = req.user?.uid;
    if (!requesterUid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    const pending = await userRequestService.getMyPendingCount(requesterUid);
    return handleSuccess({
      res,
      message: "Contagem de solicitações pendentes.",
      data: { pending },
    });
  }),

  listMyRequests: asyncHandler(async (req: Request, res: Response) => {
    const requesterUid = req.user?.uid;
    if (!requesterUid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    const result = await userRequestService.listMyRequests(requesterUid);
    return handleSuccess({
      res,
      message: "Solicitações listadas com sucesso.",
      data: result,
      type: "requests",
    });
  }),

  getRequestById: asyncHandler(async (req: Request, res: Response) => {
    const requesterUid = req.user?.uid;
    if (!requesterUid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    const { id } = req.params;
    const result = await userRequestService.getRequestById(requesterUid, id);
    return handleSuccess({
      res,
      message: "Solicitação encontrada.",
      data: result,
      type: "request",
    });
  }),
};
