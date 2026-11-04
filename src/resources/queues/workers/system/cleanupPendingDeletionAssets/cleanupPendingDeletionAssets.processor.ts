import { Job } from "bullmq";
import { Types } from "mongoose";
import { objectStorageService } from "@resources/storage/services/objectStorage.service";
import { AssetModel } from "@domains/assets/models/asset.model";

/**
 * Janela de segurança antes do delete definitivo no storage — dá tempo de
 * reverter uma remoção acidental (nova referência ao asset dentro da janela
 * "resgata" ele, ver `incrementAssetReference`). Deliberadamente maior e
 * numa fila separada da de `santaavalia/temp/` (24h) — semânticas diferentes:
 * upload nunca confirmado vs. asset que já esteve em uso e perdeu toda
 * referência.
 */
const GRACE_PERIOD_DAYS = 7;
/**
 * Vídeo pesa até 150 MB e não tem "restaurar versão" sem referência (versões, templates e cópias já contam no
 * `reference_count`): a janela só cobre o desfazer do builder, então é curta e o arquivo sai do R2 logo.
 */
const VIDEO_GRACE_PERIOD_HOURS = 1;
const VIDEO_CONTEXT = "form-video";
const BATCH_SIZE = 100;

type Candidate = { _id: Types.ObjectId; public_id: string };

/**
 * Reclama atomicamente cada candidato antes de apagar — se um increment
 * concorrente já reativou o asset (nova referência chegou durante a janela
 * de graça, ex: alguém restaurou uma versão antiga), o filtro não bate e o
 * candidato é pulado em vez de ter sua imagem apagada enquanto volta a
 * estar em uso.
 */
const claimCandidates = async (candidates: Candidate[]): Promise<Candidate[]> => {
  const claimed: Candidate[] = [];
  for (const candidate of candidates) {
    const reclaimed = await AssetModel.findOneAndUpdate(
      { _id: candidate._id, status: "pending_deletion", reference_count: 0 },
      { $set: { status: "deleting" } },
    );
    if (reclaimed) claimed.push(candidate);
  }
  return claimed;
};

const deleteClaimedInBatches = async (
  claimed: Candidate[],
): Promise<{ deleted: number; failed: Candidate[] }> => {
  let deleted = 0;
  const failed: Candidate[] = [];

  for (let i = 0; i < claimed.length; i += BATCH_SIZE) {
    const batch = claimed.slice(i, i + BATCH_SIZE);

    try {
      const result = await objectStorageService.deleteObjects(
        batch.map((asset) => asset.public_id),
      );
      const deletedKeys = new Set(result.deleted);

      const succeeded: Types.ObjectId[] = [];
      for (const asset of batch) {
        if (deletedKeys.has(asset.public_id)) {
          succeeded.push(asset._id);
        } else {
          failed.push(asset);
        }
      }

      if (succeeded.length > 0) {
        await AssetModel.deleteMany({ _id: { $in: succeeded } });
        deleted += succeeded.length;
      }
    } catch (err) {
      console.error(`(cleanup) Erro ao deletar batch de assets a partir de ${batch[0].public_id}:`, err);
      failed.push(...batch);
    }
  }

  return { deleted, failed };
};

export const cleanupPendingDeletionAssetsProcessor = async (_job: Job) => {
  console.log("🧹 (cleanup) Iniciando limpeza de assets pending_deletion...");

  const cutoff = new Date(Date.now() - GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000);
  const videoCutoff = new Date(Date.now() - VIDEO_GRACE_PERIOD_HOURS * 60 * 60 * 1000);

  const candidates = await AssetModel.find({
    status: "pending_deletion",
    $or: [
      { context: { $ne: VIDEO_CONTEXT }, pending_deletion_at: { $lte: cutoff } },
      { context: VIDEO_CONTEXT, pending_deletion_at: { $lte: videoCutoff } },
    ],
  })
    .select("_id public_id")
    .lean();

  if (candidates.length === 0) {
    console.log("✅ (cleanup) Nenhum asset pending_deletion elegível encontrado.");
    return;
  }

  const claimed = await claimCandidates(candidates);
  if (claimed.length === 0) {
    console.log(
      "✅ (cleanup) Todos os candidatos foram re-referenciados antes da reclamação — nada a apagar.",
    );
    return;
  }

  console.log(`🔍 (cleanup) ${claimed.length} asset(s) elegível(is) para exclusão definitiva.`);

  const { deleted, failed } = await deleteClaimedInBatches(claimed);
  console.log(`✅ (cleanup) ${deleted} asset(s) excluído(s) definitivamente.`);

  if (failed.length > 0) {
    // Volta pra pending_deletion (nunca fica preso em "deleting") — tenta de novo no próximo run.
    await AssetModel.updateMany(
      { _id: { $in: failed.map((asset) => asset._id) } },
      { $set: { status: "pending_deletion" } },
    );
    console.error(
      `⚠️ (cleanup) ${failed.length} asset(s) não puderam ser excluídos — revertidos para nova tentativa.`,
    );
  }
};
