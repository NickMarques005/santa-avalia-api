export type StorageCategory = "images" | "videos"; // pode crescer para: "docs", etc.

export type StorageImageFolderType =
  | "profile"
  | "event"
  | "form"
  | "evaluation"
  | "custom";

export type StoragePaths = {
  [key in StorageCategory]: {
    [folder in StorageImageFolderType]: string;
  };
};

// --- Contextos de upload do app ---

export const UPLOAD_CONTEXTS = [
  "profile",
  "event",
  "discipline",
  "academic-responsible",
  "project",
  "project-group-member",
  "form-banner",
  "form-screenshot",
  "form-inline",
  "form-reference",
  "report-logo",
  "presentation",
] as const;

export type UploadContext = (typeof UPLOAD_CONTEXTS)[number];

export const TEMP_FOLDER = "santaavalia/temp";

// --- Vídeos (bloco de vídeo do formulário) ---
// Contextos próprios, FORA de UPLOAD_CONTEXTS: o endpoint de imagens (`POST /storage/upload`) nunca deve aceitá-los.
// Vídeo vai direto ao R2 por URL pré-assinada (ver videoStorage.service) e é entregue por URL assinada, sem ImageKit.
export const VIDEO_CONTEXTS = ["form-video"] as const;
export type VideoContext = (typeof VIDEO_CONTEXTS)[number];

export const VIDEO_TEMP_FOLDER = `${TEMP_FOLDER}/videos`;

export const VIDEO_FOLDER_MAP: Record<VideoContext, string> = {
  "form-video": "santaavalia/forms/videos",
};

export const CONTEXT_FOLDER_MAP: Record<UploadContext, string> = {
  profile: "santaavalia/profile",
  event: "santaavalia/events",
  discipline: "santaavalia/disciplines",
  "academic-responsible": "santaavalia/academic-responsibles",
  project: "santaavalia/projects",
  "project-group-member": "santaavalia/projects/group-members",
  "form-banner": "santaavalia/forms/banners",
  "form-screenshot": "santaavalia/forms/screenshots",
  "form-inline": "santaavalia/forms/inline-images",
  "form-reference": "santaavalia/forms/reference-images",
  "report-logo": "santaavalia/reports/logos",
  presentation: "santaavalia/presentations",
};

/**
 * Limite de resolução por contexto de upload — aplicado como parâmetro `tr=`
 * de transformação do ImageKit na URL de entrega (on-the-fly, não altera o
 * objeto salvo no R2 — ver `imageDeliveryUrl.service.ts`). `"fill"` recorta
 * pro aspect ratio exato (avatares/imagens quadradas); `"limit"` só reduz
 * sem recortar nem ampliar (banners/capas, onde cortar perderia conteúdo).
 * Dimensões de `form-banner`/`form-reference` espelham o hint mostrado na UI
 * (`ThemeSidebarFormHeaderContent.tsx`: "Recomendado: 1200x300px" /
 * "Recomendado: 400x400px").
 */
export const CONTEXT_MAX_DIMENSIONS: Record<
  UploadContext,
  { width: number; height: number; crop: "limit" | "fill" }
> = {
  profile: { width: 500, height: 500, crop: "fill" },
  event: { width: 1600, height: 900, crop: "limit" },
  discipline: { width: 500, height: 500, crop: "fill" },
  "academic-responsible": { width: 500, height: 500, crop: "fill" },
  project: { width: 1600, height: 900, crop: "limit" },
  "project-group-member": { width: 500, height: 500, crop: "fill" },
  "form-banner": { width: 1200, height: 300, crop: "limit" },
  "form-screenshot": { width: 1200, height: 900, crop: "limit" },
  "form-inline": { width: 1200, height: 1200, crop: "limit" },
  "form-reference": { width: 400, height: 400, crop: "fill" },
  "report-logo": { width: 600, height: 300, crop: "limit" },
  // Avatar da apresentação: quadrado, como os demais avatares.
  presentation: { width: 500, height: 500, crop: "fill" },
};