import { randomUUID } from "crypto";
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
} from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { r2Client } from "../config/r2Client.config";
import {
  UploadContext,
  CONTEXT_FOLDER_MAP,
  TEMP_FOLDER,
} from "@app-types/storage/storagePaths.types";
import { matchesDeclaredImageType } from "@domains/storage/helpers/verifyImageSignature.helper";
import { BadRequestError } from "@utils/errors";
import { generateImageUrl } from "./imageDeliveryUrl.service";

const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
// A logo entra embutida no PDF/Word (só PNG/JPEG, até 2 MB) — mais restrita que as demais imagens.
const REPORT_LOGO_MAX_BYTES = 2 * 1024 * 1024;

type S3ErrorShape = { name?: string; $metadata?: { httpStatusCode?: number } };

/**
 * Substitui `isCloudinaryNotFoundError` — usado por
 * `syncSectionImages.helper.ts` pra tratar "publicId de origem não existe
 * mais" (ex: reenvio de imageId já movido num autosave anterior) como
 * idempotente em vez de propagar falha.
 */
export const isStorageNotFoundError = (err: unknown): boolean => {
  const shape = err as S3ErrorShape;
  return shape?.name === "NoSuchKey" || shape?.name === "NotFound" || shape?.$metadata?.httpStatusCode === 404;
};

const bucket = () => process.env.R2_BUCKET_NAME!;

export const objectStorageService = {
  async uploadToTemp(
    buffer: Buffer,
    mimeType: string,
    context: UploadContext,
  ): Promise<{ url: string; imageId: string }> {
    if (!ALLOWED_MIME_TYPES.includes(mimeType as (typeof ALLOWED_MIME_TYPES)[number])) {
      throw new Error(`Tipo de arquivo não permitido: ${mimeType}. Use JPEG, PNG ou WebP.`);
    }

    if (buffer.length > MAX_FILE_SIZE_BYTES) {
      throw new Error("Arquivo excede o tamanho máximo de 5 MB.");
    }

    if (context === "report-logo") {
      if (mimeType === "image/webp") throw new BadRequestError("A logo do relatório precisa ser PNG ou JPG.");
      if (buffer.length > REPORT_LOGO_MAX_BYTES) throw new BadRequestError("A logo do relatório pode ter no máximo 2 MB.");
    }

    // Nunca confiar só no Content-Type declarado pelo client — confere os
    // magic bytes reais do arquivo (RDN Segurança Form Builder, P0.4).
    if (!matchesDeclaredImageType(buffer, mimeType)) {
      throw new BadRequestError("Arquivo não corresponde ao tipo declarado.");
    }

    const extension = mimeType.split("/")[1];
    const imageId = `${TEMP_FOLDER}/${randomUUID()}.${extension}`;

    const upload = new Upload({
      client: r2Client,
      params: {
        Bucket: bucket(),
        Key: imageId,
        Body: buffer,
        ContentType: mimeType,
      },
    });

    await upload.done();

    console.log(`(r2) Upload realizado em temp: ${imageId}`);

    return {
      url: generateImageUrl(imageId, context),
      imageId,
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
    const newPublicId = `${destinationFolder}/${filename}`;

    // S3 não tem rename atômico — "mover" é copy + delete da origem. Sem
    // asset_folder desacoplado (era um passo à parte no Cloudinary): a key
    // já É a localização.
    await r2Client.send(
      new CopyObjectCommand({
        Bucket: bucket(),
        CopySource: `${bucket()}/${encodeURIComponent(publicId)}`,
        Key: newPublicId,
      }),
    );
    await r2Client.send(new DeleteObjectCommand({ Bucket: bucket(), Key: publicId }));

    console.log(`(r2) Imagem movida: ${publicId} → ${newPublicId}`);

    return {
      newPublicId,
      newUrl: generateImageUrl(newPublicId, context),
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

  /**
   * Clona um asset já definitivo em um novo imageId independente. Necessário
   * pra duplicar evento sem acoplar o novo registro ao ciclo de vida da
   * imagem original (deleteImage no soft-delete do evento de origem não pode
   * quebrar a cópia).
   *
   * Recebe o `imageId` (key) de origem, não a `url` — diferente da versão
   * Cloudinary, que fazia fetch da URL pública. Aqui é CopyObject direto
   * dentro do bucket, sem round-trip HTTP. Callers precisam passar
   * `image.imageId`.
   */
  async duplicateImage(
    sourceImageId: string,
    context: UploadContext,
  ): Promise<{ url: string; imageId: string }> {
    const destinationFolder = CONTEXT_FOLDER_MAP[context];
    const extension = sourceImageId.includes(".") ? sourceImageId.split(".").pop() : undefined;
    const newImageId = `${destinationFolder}/${randomUUID()}${extension ? `.${extension}` : ""}`;

    await r2Client.send(
      new CopyObjectCommand({
        Bucket: bucket(),
        CopySource: `${bucket()}/${encodeURIComponent(sourceImageId)}`,
        Key: newImageId,
      }),
    );

    console.log(`(r2) Imagem duplicada a partir de ${sourceImageId}: ${newImageId}`);

    return {
      url: generateImageUrl(newImageId, context),
      imageId: newImageId,
    };
  },

  /** Bytes de um objeto do bucket (ex.: a logo que o relatório embute); `null` se a key não existe. */
  async getObjectBuffer(key: string): Promise<Buffer | null> {
    try {
      const result = await r2Client.send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
      const bytes = await result.Body?.transformToByteArray();
      return bytes ? Buffer.from(bytes) : null;
    } catch (err) {
      if (isStorageNotFoundError(err)) return null;
      throw err;
    }
  },

  async deleteImage(publicId: string): Promise<void> {
    if (!publicId.startsWith("santaavalia/")) {
      throw new Error(`publicId "${publicId}" não pertence ao namespace santaavalia/.`);
    }

    await this.deleteImageByPublicId(publicId);
  },

  // Mantido para compatibilidade interna — sem validação de namespace
  async deleteImageByPublicId(publicId: string): Promise<void> {
    if (!publicId) throw new Error("publicId não fornecido.");

    try {
      await r2Client.send(new DeleteObjectCommand({ Bucket: bucket(), Key: publicId }));
      console.log(`(r2) Imagem ${publicId} excluída com sucesso.`);
    } catch (err) {
      console.error(`(r2) Erro ao deletar imagem ${publicId}:`, err);
      throw err;
    }
  },

  /**
   * Batch delete — usado pelos jobs de limpeza (`cleanupOrphanTempImages`,
   * `cleanupPendingDeletionAssets`). Até 1000 keys por chamada (S3 limit),
   * folgado pro `BATCH_SIZE = 100` usado nos jobs.
   */
  async deleteObjects(keys: string[]): Promise<{ deleted: string[]; failed: string[] }> {
    if (keys.length === 0) return { deleted: [], failed: [] };

    const result = await r2Client.send(
      new DeleteObjectsCommand({
        Bucket: bucket(),
        Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: false },
      }),
    );

    const deleted = (result.Deleted ?? []).map((d) => d.Key).filter((k): k is string => !!k);
    const failed = (result.Errors ?? []).map((e) => e.Key).filter((k): k is string => !!k);

    return { deleted, failed };
  },

  /**
   * Lista todos os objetos sob um prefixo, paginando por
   * ContinuationToken. Usado pelos jobs de limpeza pra varrer
   * `santaavalia/temp/` (substitui `cloudinary.api.resources`).
   */
  async listByPrefix(
    prefix: string,
  ): Promise<{ key: string; lastModified: Date; size: number }[]> {
    const objects: { key: string; lastModified: Date; size: number }[] = [];
    let continuationToken: string | undefined;

    do {
      const result = await r2Client.send(
        new ListObjectsV2Command({
          Bucket: bucket(),
          Prefix: prefix,
          ContinuationToken: continuationToken,
        }),
      );

      for (const item of result.Contents ?? []) {
        if (item.Key && item.LastModified) {
          objects.push({ key: item.Key, lastModified: item.LastModified, size: item.Size ?? 0 });
        }
      }

      continuationToken = result.IsTruncated ? result.NextContinuationToken : undefined;
    } while (continuationToken);

    return objects;
  },
};
