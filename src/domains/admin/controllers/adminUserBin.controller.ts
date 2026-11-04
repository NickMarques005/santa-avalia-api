import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { adminUserBinService } from "../services/adminUserBin.service";
import {
  ListBinQuerySchema,
  BulkRestoreUsersSchema,
  BulkDeleteUsersSchema,
} from "../dtos/request/adminUserBin.dto";

export const adminUserBinController = {
  listBinUsers: asyncHandler(async (req: Request, res: Response) => {
    const query = ListBinQuerySchema.parse(req.query);

    const result = await adminUserBinService.listBinUsers(query);

    return handleSuccess({
      res,
      message: "Lixeira listada com sucesso.",
      data: result.users,
      meta: result.meta,
      type: "users",
    });
  }),

  restoreUser: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    console.log(id);
    const user = await adminUserBinService.restoreUser(id);
    return handleSuccess({
      res,
      message: "Usuário restaurado com sucesso.",
      data: user,
      type: "user",
    });
  }),

  restoreAllUsers: asyncHandler(async (_req: Request, res: Response) => {
    const result = await adminUserBinService.restoreAllUsers();
    return handleSuccess({
      res,
      message: `${result.restoredCount} usuário(s) restaurado(s) com sucesso.`,
      data: result,
    });
  }),

  permanentDeleteUser: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    await adminUserBinService.permanentDeleteUser(id);
    return handleSuccess({
      res,
      message: "Usuário excluído permanentemente.",
    });
  }),

  emptyBin: asyncHandler(async (_req: Request, res: Response) => {
    const result = await adminUserBinService.emptyBin();
    return handleSuccess({
      res,
      message: `Lixeira esvaziada. ${result.deletedCount} usuário(s) removido(s).`,
      data: result,
    });
  }),

  restoreManyUsers: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkRestoreUsersSchema.parse(req.body);
    const result = await adminUserBinService.restoreManyUsers(ids);
    return handleSuccess({
      res,
      message: `${result.restoredCount} usuário(s) restaurado(s) com sucesso.`,
      data: result,
    });
  }),

  permanentDeleteManyUsers: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkDeleteUsersSchema.parse(req.body);
    const result = await adminUserBinService.permanentDeleteManyUsers(ids);
    return handleSuccess({
      res,
      message: `${result.deletedCount} usuário(s) excluído(s) permanentemente.`,
      data: result,
    });
  }),
};
