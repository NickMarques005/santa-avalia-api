import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { storageImagesService } from "../services/storage.images.service";

export const storageImagesController = {
  deleteTempImage: asyncHandler(async (req: Request, res: Response) => {
    const { publicId } = req.query;

    if (!publicId || typeof publicId !== "string") {
      return res.status(400).json({ error: "publicId é obrigatório." });
    }

    await storageImagesService.deleteTempImage(publicId);

    return handleSuccess({
      res,
      status: 200,
      message: "Imagem temporária removida com sucesso.",
    });
  }),
};
