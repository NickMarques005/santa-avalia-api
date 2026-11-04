import { BadRequestError } from "@utils/errors";
import { TEMP_FOLDER, CONTEXT_FOLDER_MAP } from "@app-types/storage/storagePaths.types";
import { objectStorageService } from "@resources/storage/services/objectStorage.service";
import { generateImageUrl } from "@resources/storage/services/imageDeliveryUrl.service";
import { AssetModel } from "@domains/assets/models/asset.model";
import { AssetService } from "@domains/assets/services/asset.service";

/**
 * Ciclo de vida da logo dos relatórios (contexto `report-logo`, escopo de asset `report`).
 *
 * A logo é um asset com contagem de referências: cada documento que a guarda (padrão do evento, template, agendamento e
 * o próprio relatório gerado, que congela a aparência) conta 1. O upload cai em `temp/`; ao salvar, `claimReportLogo`
 * move para a pasta definitiva e conta a referência. Quando a última referência some, o job `cleanupPendingDeletionAssets`
 * apaga o objeto depois da janela de graça.
 *
 * Forma da aparência: `logoImageId` (a key no R2) é o que vale; `logoUrl` é só a URL de entrega, calculada aqui — nunca
 * aceita do cliente. `showLogo: false` = relatório sem logo; ausente = herda (evento → padrão da Santa Avalia).
 */

export interface LogoAppearanceFields {
    logoImageId?: string | null;
    logoUrl?: string | null;
    showLogo?: boolean | null;
}

const LOGO_FOLDER = CONTEXT_FOLDER_MAP["report-logo"];
const TEMP_PREFIX = `${TEMP_FOLDER}/`;

/** Id de logo que o cliente pode mandar: um upload recém-feito (temp) ou uma logo definitiva já existente (reuso). */
export const isReportLogoImageId = (value: string): boolean =>
    (value.startsWith(TEMP_PREFIX) || value.startsWith(`${LOGO_FOLDER}/`)) && !value.includes("..") && !value.includes("//");

/**
 * Normaliza a logo de uma aparência que vai ser persistida e conta a referência do novo dono.
 * - `logoImageId` null/ausente → sem logo própria (limpa `logoUrl`);
 * - temp → move para a pasta definitiva;
 * - definitivo → exige asset ativo conhecido (não dá para "adotar" uma key qualquer do bucket).
 */
export const claimReportLogo = async <T extends LogoAppearanceFields>(appearance: T | null | undefined): Promise<T | null | undefined> => {
    if (!appearance) return appearance;

    const { logoImageId, ...rest } = appearance;
    if (!logoImageId) return { ...rest, logoImageId: null, logoUrl: null } as T;

    let imageId = logoImageId;
    if (imageId.startsWith(TEMP_PREFIX)) {
        const moved = await objectStorageService.moveImageFromTemp(imageId, "report-logo");
        imageId = moved.newPublicId;
    } else {
        const known = await AssetModel.exists({ public_id: imageId, status: "active" });
        if (!known) throw new BadRequestError("A logo informada não existe mais. Envie a imagem de novo.");
    }

    await AssetService.incrementAssetReference(imageId, "report-logo");
    return { ...rest, logoImageId: imageId, logoUrl: generateImageUrl(imageId, "report-logo") } as T;
};

/** Solta a referência de um dono que deixou de guardar a logo (troca, remoção ou exclusão do documento). */
export const releaseReportLogo = async (appearance: LogoAppearanceFields | null | undefined): Promise<void> => {
    if (appearance?.logoImageId) await AssetService.decrementAssetReference(appearance.logoImageId);
};

/** Atualização de um dono que já guardava `previous`: conta a nova logo e solta a antiga (nada muda se for a mesma). */
export const swapReportLogo = async <T extends LogoAppearanceFields>(
    previous: LogoAppearanceFields | null | undefined,
    next: T | null | undefined,
): Promise<T | null | undefined> => {
    if (next && next.logoImageId && next.logoImageId === previous?.logoImageId) {
        return { ...next, logoUrl: previous.logoUrl ?? generateImageUrl(next.logoImageId, "report-logo") };
    }
    const claimed = await claimReportLogo(next);
    await releaseReportLogo(previous);
    return claimed;
};
