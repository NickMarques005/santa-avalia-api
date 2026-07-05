import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleError, handleSuccess } from "@utils/handlers/response/responseHandler";
import { UnauthorizedError } from "@utils/errors";
import { userRequestService } from "../services/userRequest.service";
import {
  CreateRoleChangeRequestSchema,
  RequestAccountValidationSchema,
  CreateEventAccessRequestSchema,
  CreateProjectEvaluationRequestSchema,
} from "../dtos/request/request.dto";

export const userRequestController = {
  createRoleChangeRequest: asyncHandler(async (req: Request, res: Response) => {
    const requesterUid = req.user?.uid;
    if (!requesterUid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    const payload = CreateRoleChangeRequestSchema.parse(req.body);
    try {
      const result = await userRequestService.createRoleChangeRequest(requesterUid, payload);
      return handleSuccess({
        res,
        status: 201,
        message: "Solicitação enviada com sucesso.",
        data: result,
        type: "request",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao criar solicitação.",
      });
    }
  }),

  requestAccountValidation: asyncHandler(async (req: Request, res: Response) => {
    const requesterUid = req.user?.uid;
    if (!requesterUid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    const payload = RequestAccountValidationSchema.parse(req.body);
    try {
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
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao enviar solicitação.",
      });
    }
  }),

  createEventAccessRequest: asyncHandler(async (req: Request, res: Response) => {
    const requesterUid = req.user?.uid;
    if (!requesterUid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    const payload = CreateEventAccessRequestSchema.parse(req.body);
    try {
      const result = await userRequestService.createEventAccessRequest(requesterUid, payload);
      return handleSuccess({
        res,
        status: 201,
        message: "Solicitação de acesso ao evento enviada com sucesso.",
        data: result,
        type: "request",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao criar solicitação de acesso ao evento.",
      });
    }
  }),

  createProjectEvaluationRequest: asyncHandler(async (req: Request, res: Response) => {
    const requesterUid = req.user?.uid;
    if (!requesterUid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    const payload = CreateProjectEvaluationRequestSchema.parse(req.body);
    try {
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
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao criar solicitação de avaliação.",
      });
    }
  }),

  getMyPendingCount: asyncHandler(async (req: Request, res: Response) => {
    const requesterUid = req.user?.uid;
    if (!requesterUid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    try {
      const pending = await userRequestService.getMyPendingCount(requesterUid);
      return handleSuccess({
        res,
        message: "Contagem de solicitações pendentes.",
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

  listMyRequests: asyncHandler(async (req: Request, res: Response) => {
    const requesterUid = req.user?.uid;
    if (!requesterUid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    try {
      const result = await userRequestService.listMyRequests(requesterUid);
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

  getRequestById: asyncHandler(async (req: Request, res: Response) => {
    const requesterUid = req.user?.uid;
    if (!requesterUid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    const { id } = req.params;
    try {
      const result = await userRequestService.getRequestById(requesterUid, id);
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
};
