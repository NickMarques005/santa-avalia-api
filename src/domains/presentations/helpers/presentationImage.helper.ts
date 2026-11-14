import { BadRequestError } from "@utils/errors";
import { TEMP_FOLDER } from "@app-types/storage/storagePaths.types";
import { objectStorageService } from "@resources/storage/services/objectStorage.service";

type PresentationImage = { url: string; imageId: string };

/**
 * Avatar da apresentação (contexto de upload `presentation`). O cliente só pode mandar:
 * - o avatar atual (mesmo `imageId`) → fica como está (a URL salva vence a do cliente);
 * - um upload novo, ainda em `temp/` → é movido para `santaavalia/presentations`;
 * - `null` → sem avatar.
 * Qualquer outro `imageId` é recusado: um arquivo de outro registro não pode virar avatar daqui.
 */
export const resolvePresentationImage = async (
  next: PresentationImage | null,
  current: PresentationImage | null | undefined,
): Promise<PresentationImage | null> => {
  if (!next) return null;
  if (current?.imageId && next.imageId === current.imageId) return current;
  if (!next.imageId.startsWith(`${TEMP_FOLDER}/`) || next.imageId.includes("..")) {
    throw new BadRequestError("Imagem inválida — envie o avatar de novo.");
  }
  const moved = await objectStorageService.moveImageFromTemp(next.imageId, "presentation");
  return { url: moved.newUrl, imageId: moved.newPublicId };
};

/** Apaga um avatar que saiu de uso (trocado, removido ou apresentação excluída). Falha só vira aviso. */
export const deletePresentationImage = async (imageId: string | null | undefined): Promise<void> => {
  if (!imageId) return;
  try {
    await objectStorageService.deleteImage(imageId);
  } catch (err) {
    console.warn("(presentation) Falha ao apagar o avatar antigo:", err);
  }
};
