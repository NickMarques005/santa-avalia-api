import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { storageService } from "../services/storage.service";
import {
  UPLOAD_CONTEXTS,
  UploadContext,
} from "@app-types/storage/storagePaths.types";
import { z } from "zod";
import { CONTEXT_UPLOAD_PERMISSIONS, VIDEO_UPLOAD_ROLES } from "../constants/storage.permissions";
import { videoUploadService } from "../services/videoUpload.service";
import { UserRoleType } from "@app-types/user/role.types";
import { BadRequestError, ForbiddenError } from "@utils/errors";

const InitVideoUploadDto = z.object({
  mimeType: z.string(),
  size: z.number().int().positive(),
});
const CompleteVideoUploadDto = z.object({ videoId: z.string().min(1) });

const assertCanUploadVideo = (role: UserRoleType) => {
  if (!VIDEO_UPLOAD_ROLES.includes(role)) throw new ForbiddenError("Sem permissão para enviar vídeo.");
};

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

  // POST /storage/video/init — valida e devolve a URL pré-assinada para o navegador enviar o vídeo direto ao R2.
  initVideoUpload: asyncHandler(async (req: Request, res: Response) => {
    assertCanUploadVideo(req.user!.role as UserRoleType);
    const dto = InitVideoUploadDto.parse(req.body);
    const result = await videoUploadService.init(dto);
    return handleSuccess({ res, status: 201, data: result });
  }),

  // POST /storage/video/complete — confere tamanho/contêiner/duração do que foi enviado (apaga o temporário se reprovar).
  completeVideoUpload: asyncHandler(async (req: Request, res: Response) => {
    assertCanUploadVideo(req.user!.role as UserRoleType);
    const dto = CompleteVideoUploadDto.parse(req.body);
    const result = await videoUploadService.complete(dto.videoId);
    return handleSuccess({ res, data: result });
  }),

  // GET /storage/video/preview-url?videoId=… — toca um vídeo recém-enviado (ainda em temp/) no builder, antes do
  // form ser salvo. Só a key que `init` gera é aceita; vídeos definitivos são tocados pelas rotas do form.
  previewVideoUrl: asyncHandler(async (req: Request, res: Response) => {
    assertCanUploadVideo(req.user!.role as UserRoleType);
    const videoId = typeof req.query.videoId === "string" ? req.query.videoId : "";
    const result = await videoUploadService.previewUrl(videoId);
    return handleSuccess({ res, data: result });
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
