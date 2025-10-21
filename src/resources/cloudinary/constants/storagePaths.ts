import { StoragePaths } from "@app-types/storage/storagePaths.types";
/**
 * Mapeia o tipo da imagem para a pasta usada no Cloudinary.
 */

export const storagePaths: StoragePaths = {
  images: {
    profile: "profile/pictures",
    event: "events",
    form: "forms",
    evaluation: "evaluations",
    custom: "others",
  },
};
