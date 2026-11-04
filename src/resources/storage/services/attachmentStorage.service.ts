import {
    DeleteObjectCommand,
    DeleteObjectsCommand,
    GetObjectCommand,
    ListObjectsV2Command,
    PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { r2Client } from "../config/r2Client.config";

/**
 * Storage PRIVADO dos anexos das respostas (arquivos de terceiros): fora do ImageKit e de qualquer URL pública — o
 * único acesso é a URL assinada e curta de `getSignedUrl`, emitida depois de checar quem pode ver a avaliação.
 */
const bucket = () => process.env.R2_BUCKET_NAME!;

/** `Content-Disposition` com nome seguro: fallback ASCII + `filename*` UTF-8 (RFC 5987). */
const buildDisposition = (kind: "inline" | "attachment", fileName: string): string => {
    const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
};

export const attachmentStorageService = {
    async upload(key: string, buffer: Buffer, mimeType: string): Promise<void> {
        await r2Client.send(
            new PutObjectCommand({
                Bucket: bucket(),
                Key: key,
                Body: buffer,
                ContentType: mimeType,
                // Mesmo que alguém chegue ao objeto sem passar pela URL assinada, o padrão é baixar, não abrir.
                ContentDisposition: "attachment",
                CacheControl: "private, no-store",
            }),
        );
    },

    /** `inline` só para imagem (o chamador decide); o tipo devolvido é sempre o conferido no upload. */
    async getSignedUrl(key: string, opts: { mimeType: string; fileName: string; inline: boolean; ttlSeconds?: number }): Promise<string> {
        const command = new GetObjectCommand({
            Bucket: bucket(),
            Key: key,
            ResponseContentType: opts.mimeType,
            ResponseContentDisposition: buildDisposition(opts.inline ? "inline" : "attachment", opts.fileName),
            ResponseCacheControl: "private, no-store",
        });
        return getSignedUrl(r2Client, command, { expiresIn: opts.ttlSeconds ?? 60 });
    },

    /** Apagar objeto inexistente não é erro no R2. */
    async delete(key: string): Promise<void> {
        await r2Client.send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
    },

    /** Apaga tudo sob o prefixo (todos os anexos de uma avaliação). */
    async deleteByPrefix(prefix: string): Promise<void> {
        let token: string | undefined;
        do {
            const page = await r2Client.send(new ListObjectsV2Command({ Bucket: bucket(), Prefix: prefix, ContinuationToken: token }));
            const keys = (page.Contents ?? []).flatMap((item) => (item.Key ? [{ Key: item.Key }] : []));
            if (keys.length > 0) {
                await r2Client.send(new DeleteObjectsCommand({ Bucket: bucket(), Delete: { Objects: keys, Quiet: true } }));
            }
            token = page.IsTruncated ? page.NextContinuationToken : undefined;
        } while (token);
    },
};
