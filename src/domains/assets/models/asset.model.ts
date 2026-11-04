import { Model, Schema, model } from "mongoose";
import { AssetDocument } from "@app-types/models/asset.model.types";
import { UPLOAD_CONTEXTS, VIDEO_CONTEXTS } from "@app-types/storage/storagePaths.types";

/**
 * Reference counting de imagens do Form Builder (Fase 1 do versionamento de
 * imagens — ver RFD "Versionamento de Imagens no Form Builder"). Nunca
 * exposto como endpoint público — só os serviços de forms/formVersions/
 * templates chamam AssetService (@domains/assets/services/asset.service).
 *
 * Sem lifecycle/audit plugin: não é entidade de domínio com dono/soft-delete,
 * é contagem de uso interna. `public_id` (não `cloudinary_public_id`) é
 * proposital — mantém o nome agnóstico de provedor de storage.
 */
const assetSchema = new Schema<AssetDocument>(
    {
        public_id: { type: String, required: true, unique: true },
        scope: { type: String, enum: ["form", "report"], required: true },
        context: { type: String, enum: [...UPLOAD_CONTEXTS, ...VIDEO_CONTEXTS], required: true },
        reference_count: { type: Number, required: true, default: 0 },
        status: {
            type: String,
            enum: ["active", "pending_deletion"],
            required: true,
            default: "active",
        },
        pending_deletion_at: { type: Date, default: null },
    },
    { timestamps: true },
);

// Usado pelo job de GC (cleanupPendingDeletionAssets) pra varrer só os
// candidatos elegíveis sem full scan da coleção.
assetSchema.index({ status: 1, pending_deletion_at: 1 });

export const AssetModel: Model<AssetDocument> = model<AssetDocument>("Asset", assetSchema);
