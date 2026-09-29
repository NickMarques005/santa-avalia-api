import { AcademicResponsible } from "@app-types/shared/academicResponsible.types";
import { objectStorageService } from "@resources/storage/services/objectStorage.service";
import { TEMP_FOLDER } from "@app-types/storage/storagePaths.types";

/**
 * Move pra pasta definitiva o avatar de um responsável acadêmico que ainda
 * está em temp/ — mesmo padrão de moveImageFromTemp já usado pro campo
 * `image` de Discipline. Item sem avatarImageId em temp/ passa direto.
 * Reaproveitado por Discipline (evento) e TemplateDiscipline.
 */
const moveAcademicResponsibleAvatar = async (
  item: AcademicResponsible,
): Promise<AcademicResponsible> => {
  if (!item.avatarImageId?.startsWith(`${TEMP_FOLDER}/`)) return item;
  const moved = await objectStorageService.moveImageFromTemp(item.avatarImageId, "academic-responsible");
  return { ...item, avatarUrl: moved.newUrl, avatarImageId: moved.newPublicId };
};

export const processAcademicResponsiblesForCreate = async (
  items?: AcademicResponsible[] | null,
): Promise<AcademicResponsible[]> => {
  if (!items?.length) return [];
  return Promise.all(items.map(moveAcademicResponsibleAvatar));
};

/**
 * Move avatares novos de temp/ e deleta (best-effort) os avatares antigos
 * que saíram do array ou trocaram de imagem — mesmo padrão non-blocking já
 * usado pro campo `image` de Discipline.
 */
export const processAcademicResponsiblesForUpdate = async (
  current: AcademicResponsible[] | undefined,
  incoming: AcademicResponsible[],
): Promise<AcademicResponsible[]> => {
  const processed = await Promise.all(incoming.map(moveAcademicResponsibleAvatar));

  const keptImageIds = new Set(processed.map((i) => i.avatarImageId).filter(Boolean));
  const removedImageIds = (current ?? [])
    .map((i) => i.avatarImageId)
    .filter((id): id is string => !!id && !keptImageIds.has(id));

  await Promise.all(
    removedImageIds.map((id) =>
      objectStorageService.deleteImage(id).catch((err) =>
        console.warn(
          "(processAcademicResponsiblesForUpdate) Falha ao deletar avatar antigo do Cloudinary:",
          err,
        ),
      ),
    ),
  );

  return processed;
};
