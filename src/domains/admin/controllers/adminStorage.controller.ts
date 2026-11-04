import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { adminStorageService } from "../services/adminStorage.service";
import {
  DeleteStorageFilesSchema,
  StorageBrowseQuerySchema,
  StorageFilesQuerySchema,
  StorageKeyQuerySchema,
  StorageRefreshQuerySchema,
} from "../dtos/request/adminStorage.dto";

export const adminStorageController = {
  getOverview: asyncHandler(async (req: Request, res: Response) => {
    const { refresh } = StorageRefreshQuerySchema.parse(req.query);
    return handleSuccess({ res, data: await adminStorageService.getOverview(refresh), type: "storage-overview" });
  }),

  getUsages: asyncHandler(async (req: Request, res: Response) => {
    const { key } = StorageKeyQuerySchema.parse(req.query);
    return handleSuccess({ res, data: await adminStorageService.getUsages(key), type: "storage-usages" });
  }),

  browse: asyncHandler(async (req: Request, res: Response) => {
    const query = StorageBrowseQuerySchema.parse(req.query);
    return handleSuccess({ res, data: await adminStorageService.browse(query), type: "storage-browse" });
  }),

  listFiles: asyncHandler(async (req: Request, res: Response) => {
    const query = StorageFilesQuerySchema.parse(req.query);
    return handleSuccess({ res, data: await adminStorageService.listFiles(query), type: "storage-files" });
  }),

  getSignedUrl: asyncHandler(async (req: Request, res: Response) => {
    const { key } = StorageKeyQuerySchema.parse(req.query);
    return handleSuccess({ res, data: await adminStorageService.getSignedUrl(key), type: "storage-signed-url" });
  }),

  scanOrphans: asyncHandler(async (req: Request, res: Response) => {
    const { refresh } = StorageRefreshQuerySchema.parse(req.query);
    return handleSuccess({ res, data: await adminStorageService.scanOrphans(refresh), type: "storage-orphans" });
  }),

  deleteFiles: asyncHandler(async (req: Request, res: Response) => {
    const { keys, force } = DeleteStorageFilesSchema.parse(req.body);
    const result = await adminStorageService.deleteFiles(keys, force);
    return handleSuccess({
      res,
      message: `${result.deleted.length} arquivo(s) apagado(s)${result.skippedInUse.length ? `, ${result.skippedInUse.length} mantido(s) por estar(em) em uso` : ""}.`,
      data: result,
      type: "storage-delete",
    });
  }),
};
