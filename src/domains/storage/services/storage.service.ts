import { objectStorageService } from "@resources/storage/services/objectStorage.service";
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
    return objectStorageService.uploadToTemp(buffer, mimeType, context);
  },

  async deleteImage(imageId: string): Promise<void> {
    if (imageId.includes("..") || imageId.includes("//")) {
      throw new BadRequestError("imageId inválido.");
    }

    if (!imageId.startsWith("santaavalia/")) {
      throw new BadRequestError("imageId deve pertencer ao namespace santaavalia/.");
    }

    await objectStorageService.deleteImage(imageId);
  },
};
