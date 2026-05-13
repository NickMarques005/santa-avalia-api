import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleError,
  handleSuccess,
} from "@utils/handlers/response/responseHandler";
import { UnauthorizedError } from "@utils/errors";
import { userRequestService } from "../services/userRequest.service";
import {
  CreateRoleChangeRequestSchema,
  RequestAccountValidationSchema,
} from "../dtos/request/request.dto";

export const userRequestController = {
  createRoleChangeRequest: asyncHandler(async (req: Request, res: Response) => {
    const requesterUid = req.user?.uid;
    if (!requesterUid)
      throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    const payload = CreateRoleChangeRequestSchema.parse(req.body);
    try {
      const result = await userRequestService.createRoleChangeRequest(
        requesterUid,
        payload,
      );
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

  requestAccountValidation: asyncHandler(
    async (req: Request, res: Response) => {
      const requesterUid = req.user?.uid;
      if (!requesterUid)
        throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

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
    },
  ),

  listMyRequests: asyncHandler(async (req: Request, res: Response) => {
    const requesterUid = req.user?.uid;
    if (!requesterUid)
      throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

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
};
