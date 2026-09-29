import { Job } from "bullmq";
import { objectStorageService } from "@resources/storage/services/objectStorage.service";
import { TEMP_FOLDER } from "@app-types/storage/storagePaths.types";

const TTL_HOURS = 24;
const BATCH_SIZE = 100;

const deleteInBatches = async (
  keys: string[],
): Promise<{ deleted: number; failed: string[] }> => {
  let deleted = 0;
  const failed: string[] = [];

  for (let i = 0; i < keys.length; i += BATCH_SIZE) {
    const batch = keys.slice(i, i + BATCH_SIZE);

    try {
      const result = await objectStorageService.deleteObjects(batch);
      deleted += result.deleted.length;
      failed.push(...result.failed);
    } catch (err) {
      console.error(`(cleanup) Erro ao deletar batch a partir de ${batch[0]}:`, err);
      failed.push(...batch);
    }
  }

  return { deleted, failed };
};

export const cleanupOrphanTempImagesProcessor = async (_job: Job) => {
  console.log("🧹 (cleanup) Iniciando limpeza de imagens temporárias órfãs...");

  const cutoff = new Date(Date.now() - TTL_HOURS * 60 * 60 * 1000);

  const allObjects = await objectStorageService.listByPrefix(`${TEMP_FOLDER}/`);

  const orphans = allObjects.filter((obj) => obj.lastModified < cutoff);

  if (orphans.length === 0) {
    console.log(`✅ (cleanup) Nenhuma imagem órfã encontrada em ${TEMP_FOLDER}/.`);
    return;
  }

  const totalBytes = orphans.reduce((acc, obj) => acc + obj.size, 0);
  const totalMb = (totalBytes / 1024 / 1024).toFixed(2);

  console.log(
    `🔍 (cleanup) ${orphans.length} imagem(ns) com mais de ${TTL_HOURS}h encontrada(s) (${totalMb} MB).`,
  );

  const keys = orphans.map((obj) => obj.key);
  const { deleted, failed } = await deleteInBatches(keys);

  console.log(`✅ (cleanup) ${deleted} imagem(ns) deletada(s) de ${TEMP_FOLDER}/.`);

  if (failed.length > 0) {
    console.error(
      `⚠️ (cleanup) ${failed.length} imagem(ns) não puderam ser deletadas:`,
      failed,
    );
  }
};
