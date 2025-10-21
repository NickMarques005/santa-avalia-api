export type StorageCategory = "images"; // pode crescer para: "docs", "videos", etc.

export type StorageImageFolderType =
  | "profile"
  | "event"
  | "form"
  | "evaluation"
  | "custom";

// Estrutura geral para armazenamento
export type StoragePaths = {
  [key in StorageCategory]: {
    [folder in StorageImageFolderType]: string;
  };
};