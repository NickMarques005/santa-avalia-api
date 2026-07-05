export type StorageCategory = "images"; // pode crescer para: "docs", "videos", etc.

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
  "project",
  "project-group-member",
  "form-banner",
  "form-screenshot",
  "form-inline",
  "form-reference",
] as const;

export type UploadContext = (typeof UPLOAD_CONTEXTS)[number];

export const TEMP_FOLDER = "santaavalia/temp";

export const CONTEXT_FOLDER_MAP: Record<UploadContext, string> = {
  profile: "santaavalia/profile",
  event: "santaavalia/events",
  discipline: "santaavalia/disciplines",
  project: "santaavalia/projects",
  "project-group-member": "santaavalia/projects/group-members",
  "form-banner": "santaavalia/forms/banners",
  "form-screenshot": "santaavalia/forms/screenshots",
  "form-inline": "santaavalia/forms/inline-images",
  "form-reference": "santaavalia/forms/reference-images",
};