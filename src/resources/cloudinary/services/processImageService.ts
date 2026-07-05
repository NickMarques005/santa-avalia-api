import { v2 as cloudinary } from "cloudinary";
import {
  UploadContext,
  CONTEXT_FOLDER_MAP,
  TEMP_FOLDER,
} from "@app-types/storage/storagePaths.types";

const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export const processImageService = {
  async uploadToTemp(
    buffer: Buffer,
    mimeType: string,
  ): Promise<{ url: string; imageId: string }> {
    if (!ALLOWED_MIME_TYPES.includes(mimeType as (typeof ALLOWED_MIME_TYPES)[number])) {
      throw new Error(`Tipo de arquivo não permitido: ${mimeType}. Use JPEG, PNG ou WebP.`);
    }

    if (buffer.length > MAX_FILE_SIZE_BYTES) {
      throw new Error("Arquivo excede o tamanho máximo de 5 MB.");
    }

    const dataUri = `data:${mimeType};base64,${buffer.toString("base64")}`;

    const result = await cloudinary.uploader.upload(dataUri, {
      folder: TEMP_FOLDER,
      resource_type: "image",
    });

    console.log(`(cloudinary) Upload realizado em temp: ${result.public_id}`);

    return {
      url: result.secure_url,
      imageId: result.public_id,
    };
  },

  async moveImageFromTemp(
    publicId: string,
    context: UploadContext,
  ): Promise<{ newPublicId: string; newUrl: string }> {
    const tempPrefix = `${TEMP_FOLDER}/`;

    if (!publicId.startsWith(tempPrefix)) {
      throw new Error(
        `publicId "${publicId}" não está na pasta ${TEMP_FOLDER}/. Operação cancelada.`,
      );
    }

    const filename = publicId.slice(tempPrefix.length);
    const destinationFolder = CONTEXT_FOLDER_MAP[context];
    console.log(`(cloudinary) DEBUG move: publicId=${publicId}, context=${context}, dest=${destinationFolder}`);
    const newPublicId = `${destinationFolder}/${filename}`;

    const result = await cloudinary.uploader.rename(publicId, newPublicId);

    console.log(`(cloudinary) Imagem movida: ${publicId} → ${newPublicId}`);

    return {
      newPublicId: result.public_id,
      newUrl: result.secure_url,
    };
  },

  // Retorna null se publicId não está em temp (não precisa mover).
  async tryMoveImageFromTemp(
    publicId: string | null | undefined,
    context: UploadContext,
  ): Promise<{ newPublicId: string; newUrl: string } | null> {
    if (!publicId || !publicId.startsWith(`${TEMP_FOLDER}/`)) return null;
    return this.moveImageFromTemp(publicId, context);
  },

  async deleteImage(publicId: string): Promise<void> {
    if (!publicId.startsWith("santaavalia/")) {
      throw new Error(
        `publicId "${publicId}" não pertence ao namespace santaavalia/.`,
      );
    }

    const result = await cloudinary.uploader.destroy(publicId);

    if (result.result === "ok") {
      console.log(`(cloudinary) Imagem ${publicId} excluída com sucesso.`);
    } else if (result.result === "not found") {
      console.log(`(cloudinary) Imagem ${publicId} não encontrada, ignorando.`);
    } else {
      console.error(
        `(cloudinary) Erro ao deletar imagem ${publicId}: ${result.result}`,
      );
    }
  },

  // Mantido para compatibilidade interna — sem validação de namespace
  async deleteImageByPublicId(publicId: string): Promise<void> {
    if (!publicId) throw new Error("publicId não fornecido.");

    const result = await cloudinary.uploader.destroy(publicId);

    if (result.result === "ok") {
      console.log(`(cloudinary) Imagem ${publicId} excluída com sucesso.`);
    } else if (result.result === "not found") {
      console.log(`(cloudinary) Imagem ${publicId} não encontrada, ignorando.`);
    } else {
      console.error(
        `(cloudinary) Erro ao deletar imagem ${publicId}: ${result.result}`,
      );
    }
  },
};
