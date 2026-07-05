import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleError,
  handleSuccess,
} from "@utils/handlers/response/responseHandler";
import { adminUserBinService } from "../services/adminUserBin.service";
import {
  ListBinQuerySchema,
  BulkRestoreUsersSchema,
  BulkDeleteUsersSchema,
} from "../dtos/request/adminUserBin.dto";

export const adminUserBinController = {
  listBinUsers: asyncHandler(async (req: Request, res: Response) => {
    const query = ListBinQuerySchema.parse(req.query);

    try {
      const result = await adminUserBinService.listBinUsers(query);

      return handleSuccess({
        res,
        message: "Lixeira listada com sucesso.",
        data: result.users,
        meta: result.meta,
        type: "users",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao listar lixeira.",
      });
    }
  }),

  restoreUser: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    console.log(id);
    try {
      const user = await adminUserBinService.restoreUser(id);
      return handleSuccess({
        res,
        message: "Usuário restaurado com sucesso.",
        data: user,
        type: "user",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao restaurar usuário.",
      });
    }
  }),

  restoreAllUsers: asyncHandler(async (_req: Request, res: Response) => {
    try {
      const result = await adminUserBinService.restoreAllUsers();
      return handleSuccess({
        res,
        message: `${result.restoredCount} usuário(s) restaurado(s) com sucesso.`,
        data: result,
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao restaurar todos os usuários.",
      });
    }
  }),

  permanentDeleteUser: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    try {
      await adminUserBinService.permanentDeleteUser(id);
      return handleSuccess({
        res,
        message: "Usuário excluído permanentemente.",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao excluir usuário permanentemente.",
      });
    }
  }),

  emptyBin: asyncHandler(async (_req: Request, res: Response) => {
    try {
      const result = await adminUserBinService.emptyBin();
      return handleSuccess({
        res,
        message: `Lixeira esvaziada. ${result.deletedCount} usuário(s) removido(s).`,
        data: result,
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao esvaziar lixeira.",
      });
    }
  }),

  restoreManyUsers: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkRestoreUsersSchema.parse(req.body);
    try {
      const result = await adminUserBinService.restoreManyUsers(ids);
      return handleSuccess({
        res,
        message: `${result.restoredCount} usuário(s) restaurado(s) com sucesso.`,
        data: result,
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao restaurar usuários.",
      });
    }
  }),

  permanentDeleteManyUsers: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkDeleteUsersSchema.parse(req.body);
    try {
      const result = await adminUserBinService.permanentDeleteManyUsers(ids);
      return handleSuccess({
        res,
        message: `${result.deletedCount} usuário(s) excluído(s) permanentemente.`,
        data: result,
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao excluir usuários permanentemente.",
      });
    }
  }),
};
