import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { adminUserManagementService } from "../services/adminUserManagement.service";
import {
  BulkRemoveUsersSchema,
  CreateUserSchema,
  ListUsersQuerySchema,
  UpdateUserSchema,
} from "../dtos/request/adminUserManagement.dto";

export const adminUserManagementController = {
  getUserManagementStats: asyncHandler(async (_req: Request, res: Response) => {
    const stats = await adminUserManagementService.getUserManagementStats();
    return handleSuccess({
      res,
      message: "Estatísticas de usuários.",
      data: stats,
    });
  }),

  listUsers: asyncHandler(async (req: Request, res: Response) => {
    const query = ListUsersQuerySchema.parse(req.query);

    const result = await adminUserManagementService.listUsers(query);

    return handleSuccess({
      res,
      message: "Usuários listados com sucesso.",
      data: result.users,
      meta: result.meta,
      type: "users",
    });
  }),

  getUserById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    const user = await adminUserManagementService.getUserById(id);

    return handleSuccess({
      res,
      message: "Usuário encontrado.",
      data: user,
      type: "user",
    });
  }),

  createUser: asyncHandler(async (req: Request, res: Response) => {
    const body = CreateUserSchema.parse(req.body);

    const user = await adminUserManagementService.createUser({
      name: body.name,
      username: body.username ?? body.name,
      email: body.email,
      role: body.role,
    });

    return handleSuccess({
      res,
      message: "Usuário criado com sucesso.",
      data: user,
      type: "user",
      status: 201,
    });
  }),

  updateUser: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const body = UpdateUserSchema.parse(req.body);

    const updated = await adminUserManagementService.updateUser(id, body);

    return handleSuccess({
      res,
      message: "Usuário atualizado com sucesso.",
      data: updated,
      type: "user",
    });
  }),

  removeUserToTrash: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    await adminUserManagementService.removeUserToTrash(id, req.user!.uid);

    return handleSuccess({
      res,
      message: "Usuário movido para a lixeira com sucesso.",
    });
  }),

  removeManyUsersToTrash: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkRemoveUsersSchema.parse(req.body);

    const result = await adminUserManagementService.removeManyUsersToTrash(ids, req.user!.uid);

    return handleSuccess({
      res,
      message: `${result.movedCount} usuário(s) movido(s) para a lixeira.`,
      data: result,
    });
  }),
};
