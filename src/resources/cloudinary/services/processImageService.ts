import { v2 as cloudinary } from "cloudinary";
import { StorageImageFolderType } from "@app-types/storage/storagePaths.types";
import { storagePaths } from "../constants/storagePaths";

export const processImageService = {
  async deleteImageByPublicId(publicId: string) {
    if (!publicId) {
      throw new Error("publicId não fornecido.");
    }

    const result = await cloudinary.uploader.destroy(publicId);

    console.log("(cloudinary) Resultado da exclusão: ", result);

    if (result.result !== "ok") {
      console.error("(cloudinary) Erro ao deletar imagem no Cloudinary.");
    }
    else {
      console.log("(cloudinary) Imagem excluída do cloudinary com sucesso!");
    }
  },
};
