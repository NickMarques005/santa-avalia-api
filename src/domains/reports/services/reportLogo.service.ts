import { ReportLogo } from "../documents/reportDocument.types";
import { DEFAULT_REPORT_LOGO_BASE64 } from "../constants/defaultReportLogo.data";
import { readImageInfo } from "../helpers/imageInfo.helper";
import { objectStorageService } from "@resources/storage/services/objectStorage.service";

/**
 * Logo dos relatórios em PDF e Word. A logo própria é um asset do próprio bucket (`report-logo`, ver
 * `reportLogoAssets.helper`), lida direto do R2 pela key — sem buscar URL externa. Só PNG/JPEG de verdade (pelos
 * bytes) entram no arquivo; qualquer falha cai na logo padrão — a logo nunca derruba a geração do relatório.
 */

let defaultLogo: ReportLogo | null = null;

/** Logo padrão (a da Santa Avalia, embutida em `constants/defaultReportLogo.data.ts` — o lugar de trocá-la). */
export const getDefaultReportLogo = (): ReportLogo => {
    if (!defaultLogo) {
        const data = Buffer.from(DEFAULT_REPORT_LOGO_BASE64, "base64");
        const info = readImageInfo(data);
        if (!info) throw new Error("A logo padrão dos relatórios (defaultReportLogo.data.ts) não é um PNG/JPEG válido.");
        defaultLogo = { data, ...info };
    }
    return defaultLogo;
};

/** Logo do relatório: `null` com `showLogo: false` (sem logo), a do asset informado (quando dá certo) ou a padrão. Nunca lança. */
export const resolveReportLogo = async (appearance?: { logoImageId?: string | null; showLogo?: boolean | null } | null): Promise<ReportLogo | null> => {
    if (appearance?.showLogo === false) return null;

    const imageId = appearance?.logoImageId?.trim();
    if (imageId) {
        try {
            const data = await objectStorageService.getObjectBuffer(imageId);
            const info = data ? readImageInfo(data) : null;
            if (data && info) return { data, ...info };
            console.warn(`(reportLogo) logo "${imageId}" ausente ou não é PNG/JPEG — usando a padrão.`);
        } catch (error) {
            console.warn(`(reportLogo) não foi possível ler a logo "${imageId}" — usando a padrão.`, error);
        }
    }
    return getDefaultReportLogo();
};
