import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleError,
  handleSuccess,
} from "@utils/handlers/response/responseHandler";
import { adminUserManagementService } from "../services/adminUserManagement.service";
import {
  BulkRemoveUsersSchema,
  CreateUserSchema,
  ListUsersQuerySchema,
  UpdateUserSchema,
} from "../dtos/request/adminUserManagement.dto";

export const adminUserManagementController = {
  getUserManagementStats: asyncHandler(async (_req: Request, res: Response) => {
    try {
      const stats = await adminUserManagementService.getUserManagementStats();
      return handleSuccess({
        res,
        message: "Estatísticas de usuários.",
        data: stats,
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao buscar estatísticas de usuários.",
      });
    }
  }),

  listUsers: asyncHandler(async (req: Request, res: Response) => {
    const query = ListUsersQuerySchema.parse(req.query);

    try {
      const result = await adminUserManagementService.listUsers(query);

      return handleSuccess({
        res,
        message: "Usuários listados com sucesso.",
        data: result.users,
        meta: result.meta,
        type: "users",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao listar usuários.",
      });
    }
  }),

  getUserById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    try {
      const user = await adminUserManagementService.getUserById(id);

      return handleSuccess({
        res,
        message: "Usuário encontrado.",
        data: user,
        type: "user",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao buscar usuário.",
      });
    }
  }),

  createUser: asyncHandler(async (req: Request, res: Response) => {
    const body = CreateUserSchema.parse(req.body);

    try {
      const user = await adminUserManagementService.createUser({
        name: body.name,
        username: body.username ?? body.name,
        email: body.email,
        role: body.role,
        skipVerification: body.skipVerification ?? false,
      });

      return handleSuccess({
        res,
        message: "Usuário criado com sucesso.",
        data: user,
        type: "user",
        status: 201,
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao criar usuário.",
      });
    }
  }),

  updateUser: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const body = UpdateUserSchema.parse(req.body);

    try {
      const updated = await adminUserManagementService.updateUser(id, body);

      return handleSuccess({
        res,
        message: "Usuário atualizado com sucesso.",
        data: updated,
        type: "user",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao atualizar usuário.",
      });
    }
  }),

  removeUserToTrash: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    try {
      await adminUserManagementService.removeUserToTrash(id);

      return handleSuccess({
        res,
        message: "Usuário movido para a lixeira com sucesso.",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao remover usuário.",
      });
    }
  }),

  removeManyUsersToTrash: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkRemoveUsersSchema.parse(req.body);

    try {
      const result = await adminUserManagementService.removeManyUsersToTrash(ids);

      return handleSuccess({
        res,
        message: `${result.movedCount} usuário(s) movido(s) para a lixeira.`,
        data: result,
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao mover usuários para a lixeira.",
      });
    }
  }),
};
