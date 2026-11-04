import { UploadContext, VideoContext } from "@app-types/storage/storagePaths.types";
import { WithDocument } from "./generic.model.types";

/**
 * Domínio dono da referência — "form" (Fase 1 do versionamento de
 * imagens cobre Form/FormVersion/FormTemplate, ver RFD "Versionamento de
 * Imagens no Form Builder") e "report" (logo dos relatórios: padrão do evento, template, agendamento e relatório
 * gerado — ver reportLogoAssets.helper). Outros domínios (perfil, evento, projeto,
 * disciplina, conta) continuam com delete imediato via objectStorageService,
 * fora do escopo deste sistema.
 */
export type AssetScope = "form" | "report";

export type AssetStatus = "active" | "pending_deletion";

export interface IAsset {
    public_id: string;
    scope: AssetScope;
    context: UploadContext | VideoContext;
    reference_count: number;
    status: AssetStatus;
    pending_deletion_at: Date | null;
}

/** Bookkeeping interno — sem lifecycle/audit plugin, não é entidade de domínio. */
export type AssetDocument = WithDocument<IAsset>;
