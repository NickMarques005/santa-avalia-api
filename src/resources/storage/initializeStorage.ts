import { HeadBucketCommand } from "@aws-sdk/client-s3";
import { r2Client } from "./config/r2Client.config";

export const initializeStorage = async () => {
  try {
    const bucket = process.env.R2_BUCKET_NAME;
    if (!bucket) throw new Error("R2_BUCKET_NAME não configurado corretamente");

    await r2Client.send(new HeadBucketCommand({ Bucket: bucket }));

    console.log(`(r2) Inicializado com bucket: ${bucket}`);
  } catch (error) {
    console.error("(r2) Falha na inicialização:", error);
    throw error;
  }
};
