import { CONTEXT_MAX_DIMENSIONS, UploadContext } from "@app-types/storage/storagePaths.types";

const DEFAULT_TRANSFORM = "f-auto,q-auto";

/**
 * Mapeamento de crop mode confirmado contra a doc oficial do ImageKit
 * (docs/rdns/cloudflare-r2-imagekit-storage-migration.md §5): "fill" do
 * Cloudinary vira o comportamento default do ImageKit (w+h sem parâmetro
 * extra, crop pro aspect ratio exato); "limit" vira `c-at_max` (encolhe sem
 * cortar nem ampliar).
 */
export function generateImageUrl(imageId: string, context: UploadContext): string {
  const { width, height, crop } = CONTEXT_MAX_DIMENSIONS[context];
  const cropParam = crop === "limit" ? ",c-at_max" : "";
  const base = process.env.IMAGEKIT_URL_ENDPOINT!.replace(/\/+$/, "");

  return `${base}/${imageId}?tr=w-${width},h-${height}${cropParam},${DEFAULT_TRANSFORM}`;
}
