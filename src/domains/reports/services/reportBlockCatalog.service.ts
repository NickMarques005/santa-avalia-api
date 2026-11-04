import { ReportType, ReportFormatType } from "@app-types/models/report.model.types";
import { getReportBlockCatalog } from "../constants/reportBlockCatalog.constants";
import { BadRequestError } from "@utils/errors";

export interface ResolvedBlocks {
    blocks: string[];
    blockParams: Record<string, number>;
}

/**
 * Valida `blocks`/`blockParams` contra o catálogo do `type` pedido (RDN
 * Relatórios §2) e resolve o comportamento opt-out (`blocks` ausente =
 * tudo ligado; `[]` = só o mandatório) + remoção automática de blocos com
 * gráfico em CSV.
 */
export const resolveReportBlocks = (
    type: ReportType,
    format: ReportFormatType,
    requestedBlocks: string[] | undefined,
    requestedParams: Record<string, number> | undefined,
): ResolvedBlocks => {
    const catalog = getReportBlockCatalog(type);
    const catalogById = new Map(catalog.map((b) => [b.id, b]));

    // `blocks` ausente = todas as peças; `[]` = só o conteúdo mandatório (D7.3 — antes `[]` virava "todas").
    let blocks = requestedBlocks === undefined ? catalog.map((b) => b.id) : Array.from(new Set(requestedBlocks));

    for (const id of blocks) {
        if (!catalogById.has(id)) {
            throw new BadRequestError(`Bloco "${id}" não pertence ao catálogo do tipo "${type}".`);
        }
    }

    // Blocos chart:true somem silenciosamente em CSV — nunca erro (RDN §3).
    if (format === "csv") {
        blocks = blocks.filter((id) => !catalogById.get(id)!.chart);
    }

    const blockParams: Record<string, number> = {};
    for (const id of blocks) {
        const definition = catalogById.get(id)!;
        if (!definition.param) continue;

        const provided = requestedParams?.[definition.param.key];
        const value = provided ?? definition.param.default;
        if (value < definition.param.min || value > definition.param.max) {
            throw new BadRequestError(
                `Parâmetro "${definition.param.key}" deve estar entre ${definition.param.min} e ${definition.param.max}.`,
            );
        }
        blockParams[definition.param.key] = value;
    }

    return { blocks, blockParams };
};
