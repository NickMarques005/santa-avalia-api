import { S3Client } from "@aws-sdk/client-s3";

export const r2Client = new S3Client({
  region: "auto",
  endpoint: process.env.R2_ENDPOINT,
  // O SDK novo embute `x-amz-checksum-crc32` (CRC32 do corpo vazio) na URL pré-assinada; o PUT do navegador, com outro
  // corpo, seria recusado pelo R2 (BadDigest). Só calcula checksum quando a operação exige.
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
  // Credenciais do R2, que são diferentes das credenciais da AWS. Elas são definidas nas variáveis de ambiente R2_ACCESS_KEY_ID e R2_SECRET_ACCESS_KEY.
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID!,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
  },
});
