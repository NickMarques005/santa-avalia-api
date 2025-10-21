import { cloudinary } from "./config/cloudinary.config";

export const initializeCloudinary = async () => {
  try {
    const cloudName = cloudinary.config().cloud_name;
    if (!cloudName) throw new Error("Cloudinary não configurado corretamente");

    console.log(`(cloudinary) Inicializado com cloud_name: ${cloudName}`);
  } catch (error) {
    console.error("[cloudinary) Falha na inicialização:", error);
    throw error;
  }
};