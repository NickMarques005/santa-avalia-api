import { processImageService } from "@resources/cloudinary/services/processImageService";
import {
  UploadContext,
  TEMP_FOLDER,
} from "@app-types/storage/storagePaths.types";
import { BadRequestError } from "@utils/errors";

export const storageService = {
  async uploadToTemp(
    buffer: Buffer,
    mimeType: string,
    context: UploadContext,
  ): Promise<{ url: string; imageId: string }> {
    console.log(`(storage) Upload de imagem para temp — contexto: "${context}"`);
    return processImageService.uploadToTemp(buffer, mimeType);
  },

  async deleteImage(imageId: string): Promise<void> {
    if (imageId.includes("..") || imageId.includes("//")) {
      throw new BadRequestError("imageId inválido.");
    }

    if (!imageId.startsWith("santaavalia/")) {
      throw new BadRequestError("imageId deve pertencer ao namespace santaavalia/.");
    }

    await processImageService.deleteImage(imageId);
  },
};
