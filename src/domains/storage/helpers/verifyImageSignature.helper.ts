/**
 * Confere os magic bytes reais do arquivo contra o mimetype declarado pelo
 * client — nunca confiar só no `Content-Type`/extensão (RDN Segurança
 * Form Builder, P0.4). Cobre só os tipos aceitos em `ALLOWED_MIME_TYPES`
 * (objectStorageService).
 */
const SIGNATURE_CHECKS: Record<string, (buffer: Buffer) => boolean> = {
  "image/jpeg": (buffer) =>
    buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  "image/png": (buffer) => {
    const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    return buffer.length >= PNG_SIGNATURE.length && PNG_SIGNATURE.every((byte, i) => buffer[i] === byte);
  },
  "image/webp": (buffer) =>
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP",
};

export const matchesDeclaredImageType = (buffer: Buffer, mimeType: string): boolean => {
  const check = SIGNATURE_CHECKS[mimeType];
  if (!check) return false;
  return check(buffer);
};
