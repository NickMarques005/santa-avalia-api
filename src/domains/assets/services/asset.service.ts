import { AssetModel } from "../models/asset.model";
import { UploadContext, VideoContext } from "@app-types/storage/storagePaths.types";
import { ExtractedImageRef } from "../helpers/extractImageIdsFromDocument.helper";

/**
 * Incrementa (upsert atômico) a contagem de referências de um asset. Sempre
 * reativa (`status: "active"`, `pending_deletion_at: null`) mesmo se o asset
 * estava em `pending_deletion` — uma nova referência chegando durante a
 * janela de graça "resgata" o asset, sem precisar de uma função separada de
 * restore.
 */
export const incrementAssetReference = async (
    publicId: string,
    context: UploadContext | VideoContext,
): Promise<void> => {
    await AssetModel.findOneAndUpdate(
        { public_id: publicId },
        {
            $inc: { reference_count: 1 },
            $set: { status: "active", pending_deletion_at: null },
            $setOnInsert: { public_id: publicId, scope: context === "report-logo" ? "report" : "form", context },
        },
        { upsert: true, new: true },
    );
};

/**
 * Decrementa a contagem de referências de um asset. Nunca fica negativo nem
 * perde update concorrente: o filtro `reference_count: { $gt: 0 }` é
 * re-checado pelo Mongo no momento do update (não um valor lido antes pela
 * aplicação), então duas chamadas concorrentes no mesmo `publicId` nunca
 * derrubam o contador abaixo de 0.
 *
 * Asset não rastreado (nenhum `incrementAssetReference` prévio — ex.: imagem
 * anterior ao backfill, ver docs/migrations/form-asset-refcount-backfill.mongo.js)
 * é um no-op silencioso, não um erro: nunca deleta nem falha por isso.
 */
export const decrementAssetReference = async (publicId: string): Promise<void> => {
    const updated = await AssetModel.findOneAndUpdate(
        { public_id: publicId, reference_count: { $gt: 0 } },
        { $inc: { reference_count: -1 } },
        { new: true },
    );

    if (!updated) {
        console.warn(
            `(assets) decrementAssetReference: "${publicId}" não rastreado ou já em 0 — ignorando.`,
        );
        return;
    }

    if (updated.reference_count === 0) {
        // Só vira pending_deletion se ninguém re-referenciou o asset entre o
        // decremento acima e este update — um incrementAssetReference
        // concorrente já teria voltado o status pra "active", e o filtro
        // abaixo (reference_count: 0, status: "active") não bateria.
        await AssetModel.updateOne(
            { _id: updated._id, reference_count: 0, status: "active" },
            { $set: { status: "pending_deletion", pending_deletion_at: new Date() } },
        );
    }
};

/** Incrementa cada ocorrência de uma lista extraída de `extractImageIdsFromDocument`. */
const incrementRefs = (refs: ExtractedImageRef[]): Promise<void[]> =>
    Promise.all(refs.map((ref) => incrementAssetReference(ref.imageId, ref.context)));

/** Decrementa cada ocorrência de uma lista extraída de `extractImageIdsFromDocument`. */
const decrementRefs = (refs: ExtractedImageRef[]): Promise<void[]> =>
    Promise.all(refs.map((ref) => decrementAssetReference(ref.imageId)));

export const AssetService = {
    incrementAssetReference,
    decrementAssetReference,
    incrementRefs,
    decrementRefs,
};
