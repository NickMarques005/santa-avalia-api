import { ReportContext, ReportType, ReportFormatType } from "@app-types/models/report.model.types";
import { getReportTypeDefinition } from "../constants/reportCatalog.constants";
import { BadRequestError } from "@utils/errors";

export interface ResolvedBlocks {
    blocks: string[];
    blockParams: Record<string, number>;
}

/**
 * Valida `blocks`/`blockParams` contra o catálogo do `type` no `context` pedido (RDN Relatórios §2) e resolve o
 * comportamento opt-out (`blocks` ausente = tudo ligado; `[]` = só o mandatório) + remoção automática de blocos com
 * gráfico em CSV.
 */
export const resolveReportBlocks = (
    context: ReportContext,
    type: ReportType,
    format: ReportFormatType,
    requestedBlocks: string[] | undefined,
    requestedParams: Record<string, number> | undefined,
): ResolvedBlocks => {
    const definition = getReportTypeDefinition(context, type);
    if (!definition) throw new BadRequestError(`O tipo "${type}" não existe para relatórios de ${context === "event" ? "evento" : "apresentação"}.`);
    const catalog = definition.blocks;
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
        const block = catalogById.get(id)!;
        if (!block.param) continue;

        const provided = requestedParams?.[block.param.key];
        const value = provided ?? block.param.default;
        if (value < block.param.min || value > block.param.max) {
            throw new BadRequestError(`Parâmetro "${block.param.key}" deve estar entre ${block.param.min} e ${block.param.max}.`);
        }
        blockParams[block.param.key] = value;
    }

    return { blocks, blockParams };
};
