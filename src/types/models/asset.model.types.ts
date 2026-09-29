import { UploadContext } from "@app-types/storage/storagePaths.types";
import { WithDocument } from "./generic.model.types";

/**
 * Domínio dono da referência — hoje só "form" (Fase 1 do versionamento de
 * imagens cobre Form/FormVersion/FormTemplate, ver RFD "Versionamento de
 * Imagens no Form Builder"). Outros domínios (perfil, evento, projeto,
 * disciplina, conta) continuam com delete imediato via objectStorageService,
 * fora do escopo deste sistema.
 */
export type AssetScope = "form";

export type AssetStatus = "active" | "pending_deletion";

export interface IAsset {
    public_id: string;
    scope: AssetScope;
    context: UploadContext;
    reference_count: number;
    status: AssetStatus;
    pending_deletion_at: Date | null;
}

/** Bookkeeping interno — sem lifecycle/audit plugin, não é entidade de domínio. */
export type AssetDocument = WithDocument<IAsset>;
