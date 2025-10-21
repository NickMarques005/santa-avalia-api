
import { processImageService } from "@resources/cloudinary/services/processImageService";
import { BadRequestError, InternalServerError } from "@utils/errors";

export const storageImagesService = {
  async deleteTempImage(publicId: string) {
    if (!publicId) {
      throw new BadRequestError("publicId é obrigatório para deletar imagem.");
    }

    try {
      await processImageService.deleteImageByPublicId(publicId);
    } catch (error) {
      console.error("Erro ao remover imagem temporária do Cloudinary:", error);
      throw new InternalServerError("Não foi possível remover a imagem de perfil.");
    }
  },
};
