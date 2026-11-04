import { randomUUID } from "crypto";
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { r2Client } from "../config/r2Client.config";
import { VIDEO_FOLDER_MAP, VIDEO_TEMP_FOLDER, VideoContext } from "@app-types/storage/storagePaths.types";
import {
  VIDEO_EXTENSION_MIME,
  VIDEO_MIME_EXTENSION,
  VIDEO_PLAYBACK_URL_TTL_SEC,
  VIDEO_UPLOAD_URL_TTL_SEC,
} from "@domains/storage/constants/video.constants";
import { isStorageNotFoundError } from "./objectStorage.service";

/**
 * Vídeos do formulário no R2. Diferente das imagens: o arquivo NÃO passa pela API (vai do navegador ao R2 por URL
 * pré-assinada) e a entrega é por URL assinada de reprodução — nunca pelo ImageKit nem por URL pública.
 */
const bucket = () => process.env.R2_BUCKET_NAME!;

/** Mime derivado da extensão da key (a key só nasce em `createUploadUrl`, que valida o tipo). */
export const videoMimeFromKey = (key: string): string | null => VIDEO_EXTENSION_MIME[key.split(".").pop() ?? ""] ?? null;

export const videoStorageService = {
  /** URL PUT pré-assinada para uma key nova em `santaavalia/temp/videos/`. O cliente DEVE enviar o mesmo Content-Type. */
  async createUploadUrl(mimeType: string, size: number): Promise<{ key: string; url: string; expiresIn: number; headers: Record<string, string> }> {
    const extension = VIDEO_MIME_EXTENSION[mimeType];
    const key = `${VIDEO_TEMP_FOLDER}/${randomUUID()}.${extension}`;
    const url = await getSignedUrl(
      r2Client,
      new PutObjectCommand({
        Bucket: bucket(),
        Key: key,
        ContentType: mimeType,
        ContentLength: size,
        CacheControl: "private, no-store",
      }),
      { expiresIn: VIDEO_UPLOAD_URL_TTL_SEC, signableHeaders: new Set(["content-type", "content-length"]) },
    );
    return { key, url, expiresIn: VIDEO_UPLOAD_URL_TTL_SEC, headers: { "Content-Type": mimeType } };
  },

  /** `null` quando o objeto não existe (upload não concluído ou já limpo). */
  async head(key: string): Promise<{ size: number; contentType: string | null } | null> {
    try {
      const result = await r2Client.send(new HeadObjectCommand({ Bucket: bucket(), Key: key }));
      return { size: result.ContentLength ?? 0, contentType: result.ContentType ?? null };
    } catch (err) {
      if (isStorageNotFoundError(err)) return null;
      throw err;
    }
  },

  /** Leitura de uma faixa de bytes (`Range`) — usada pelo parser de MP4 para não baixar o arquivo. */
  async readRange(key: string, start: number, length: number): Promise<Buffer> {
    const result = await r2Client.send(
      new GetObjectCommand({ Bucket: bucket(), Key: key, Range: `bytes=${start}-${start + length - 1}` }),
    );
    const bytes = await result.Body?.transformToByteArray();
    return Buffer.from(bytes ?? []);
  },

  /** temp → definitivo (`santaavalia/forms/videos/`). S3 não tem rename: copy + delete da origem. */
  async moveFromTemp(tempKey: string, context: VideoContext): Promise<string> {
    const tempPrefix = `${VIDEO_TEMP_FOLDER}/`;
    if (!tempKey.startsWith(tempPrefix)) throw new Error(`key "${tempKey}" não está em ${tempPrefix}. Operação cancelada.`);
    const newKey = `${VIDEO_FOLDER_MAP[context]}/${tempKey.slice(tempPrefix.length)}`;
    await r2Client.send(new CopyObjectCommand({ Bucket: bucket(), CopySource: `${bucket()}/${encodeURIComponent(tempKey)}`, Key: newKey }));
    await r2Client.send(new DeleteObjectCommand({ Bucket: bucket(), Key: tempKey }));
    return newKey;
  },

  async delete(key: string): Promise<void> {
    await r2Client.send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
  },

  /** URL de reprodução: tipo fixo (o conferido no envio), `inline`, sem cache. Vale para as requisições Range do player. */
  async getPlaybackUrl(key: string, mimeType: string, ttlSeconds = VIDEO_PLAYBACK_URL_TTL_SEC): Promise<string> {
    return getSignedUrl(
      r2Client,
      new GetObjectCommand({
        Bucket: bucket(),
        Key: key,
        ResponseContentType: mimeType,
        ResponseContentDisposition: "inline",
        ResponseCacheControl: "private, no-store",
      }),
      { expiresIn: ttlSeconds },
    );
  },
};
