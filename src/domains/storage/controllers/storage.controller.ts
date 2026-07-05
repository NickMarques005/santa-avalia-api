import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { storageService } from "../services/storage.service";
import {
  UPLOAD_CONTEXTS,
  UploadContext,
} from "@app-types/storage/storagePaths.types";
import { CONTEXT_UPLOAD_PERMISSIONS } from "../constants/storage.permissions";
import { UserRoleType } from "@app-types/user/role.types";
import { BadRequestError, ForbiddenError } from "@utils/errors";

export const storageController = {
  uploadFile: asyncHandler(async (req: Request, res: Response) => {
    const file = req.file;
    const { context } = req.body as { context?: string };

    if (!file) {
      throw new BadRequestError("Nenhum arquivo enviado.");
    }

    if (!context || !UPLOAD_CONTEXTS.includes(context as UploadContext)) {
      throw new BadRequestError(
        `Contexto inválido. Valores permitidos: ${UPLOAD_CONTEXTS.join(", ")}`,
      );
    }

    const uploadContext = context as UploadContext;
    const userRole = req.user!.role as UserRoleType;
    const allowedContexts = CONTEXT_UPLOAD_PERMISSIONS[userRole];

    if (!allowedContexts.includes(uploadContext)) {
      throw new ForbiddenError("Sem permissão para fazer upload neste contexto.");
    }

    const result = await storageService.uploadToTemp(
      file.buffer,
      file.mimetype,
      uploadContext,
    );

    return handleSuccess({ res, status: 201, data: result });
  }),

  deleteImage: asyncHandler(async (req: Request, res: Response) => {
    const { imageId } = req.query;

    if (!imageId || typeof imageId !== "string") {
      throw new BadRequestError("imageId é obrigatório.");
    }

    await storageService.deleteImage(imageId);

    return handleSuccess({
      res,
      status: 200,
      message: "Imagem removida com sucesso.",
    });
  }),
};
