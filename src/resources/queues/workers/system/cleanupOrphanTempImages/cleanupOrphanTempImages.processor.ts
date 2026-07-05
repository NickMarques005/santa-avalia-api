import { Job } from "bullmq";
import { cloudinary } from "@resources/cloudinary/config/cloudinary.config";
import { TEMP_FOLDER } from "@app-types/storage/storagePaths.types";

const TTL_HOURS = 24;
const BATCH_SIZE = 100;

interface CloudinaryResource {
  public_id: string;
  created_at: string;
  bytes: number;
}

const getAllTempResources = async (): Promise<CloudinaryResource[]> => {
  const resources: CloudinaryResource[] = [];
  let nextCursor: string | undefined;

  do {
    const params: Record<string, unknown> = {
      type: "upload",
      prefix: `${TEMP_FOLDER}/`,
      max_results: 500,
    };

    if (nextCursor) params.next_cursor = nextCursor;

    const result = await cloudinary.api.resources(params as Parameters<typeof cloudinary.api.resources>[0]);

    resources.push(...(result.resources as CloudinaryResource[]));
    nextCursor = result.next_cursor as string | undefined;
  } while (nextCursor);

  return resources;
};

const deleteInBatches = async (
  publicIds: string[],
): Promise<{ deleted: number; failed: string[] }> => {
  let deleted = 0;
  const failed: string[] = [];

  for (let i = 0; i < publicIds.length; i += BATCH_SIZE) {
    const batch = publicIds.slice(i, i + BATCH_SIZE);

    try {
      const result = await cloudinary.api.delete_resources(batch, {
        type: "upload",
      });

      for (const [publicId, status] of Object.entries(result.deleted)) {
        if (status === "deleted") {
          deleted++;
        } else {
          failed.push(publicId);
        }
      }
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

  const allResources = await getAllTempResources();

  const orphans = allResources.filter(
    (r) => new Date(r.created_at) < cutoff,
  );

  if (orphans.length === 0) {
    console.log("✅ (cleanup) Nenhuma imagem órfã encontrada em santaavalia/temp/.");
    return;
  }

  const totalBytes = orphans.reduce((acc, r) => acc + r.bytes, 0);
  const totalMb = (totalBytes / 1024 / 1024).toFixed(2);

  console.log(
    `🔍 (cleanup) ${orphans.length} imagem(ns) com mais de ${TTL_HOURS}h encontrada(s) (${totalMb} MB).`,
  );

  const publicIds = orphans.map((r) => r.public_id);
  const { deleted, failed } = await deleteInBatches(publicIds);

  console.log(`✅ (cleanup) ${deleted} imagem(ns) deletada(s) de santaavalia/temp/.`);

  if (failed.length > 0) {
    console.error(
      `⚠️ (cleanup) ${failed.length} imagem(ns) não puderam ser deletadas:`,
      failed,
    );
  }
};
