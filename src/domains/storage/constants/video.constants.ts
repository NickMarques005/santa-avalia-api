/**
 * Limites do bloco de vídeo do formulário. A duração é checagem de POLÍTICA (vem do `mvhd`, que o arquivo poderia
 * falsear); o teto real de recurso é o tamanho em bytes, conferido pelo `HEAD` no R2.
 */
export const VIDEO_MIME_EXTENSION: Record<string, "mp4" | "mov"> = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
};

export const VIDEO_EXTENSION_MIME: Record<string, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
};

export const VIDEO_MAX_BYTES = 150 * 1024 * 1024;
export const VIDEO_MAX_DURATION_SEC = 180;
/** Folga para arredondamento do `mvhd` (um vídeo "de 3 min" costuma medir 180,02 s). */
export const VIDEO_DURATION_TOLERANCE_SEC = 1;
export const MAX_VIDEOS_PER_FORM = 5;

/** Validade da URL pré-assinada de envio. */
export const VIDEO_UPLOAD_URL_TTL_SEC = 15 * 60;
/** Validade da URL de reprodução: cobre as várias requisições Range do player (seek) durante o play. */
export const VIDEO_PLAYBACK_URL_TTL_SEC = 30 * 60;

/** Chave de um vídeo ainda em temp: só o que `init` gera é aceito por `complete` (nunca uma key arbitrária do bucket). */
export const VIDEO_TEMP_KEY_PATTERN = /^santaavalia\/temp\/videos\/[0-9a-f-]{36}\.(mp4|mov)$/;
