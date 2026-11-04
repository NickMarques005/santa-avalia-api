import { z } from "zod";
import { isReportLogoImageId } from "../helpers/reportLogoAssets.helper";

/** Cor principal do relatório: `#rrggbb` (o que o seletor de cor do front envia). */
export const ReportColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use uma cor no formato #RRGGBB.");

/**
 * Logo: id do asset (`report-logo`) — o upload recém-feito (temp) ou uma logo definitiva já existente. Ausente/null = sem
 * logo própria (vale a do evento ou a padrão); a URL de entrega é calculada no servidor, nunca aceita do cliente.
 */
export const ReportLogoImageIdSchema = z
    .string()
    .max(300)
    .refine(isReportLogoImageId, "Logo inválida. Envie a imagem de novo.");
