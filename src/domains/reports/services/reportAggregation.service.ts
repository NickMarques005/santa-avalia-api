import { ReportDocument } from "@app-types/models/report.model.types";
import { BadRequestError } from "@utils/errors";
import { ReportContent } from "../documents/reportDocument.types";
import { getReportTypeDefinition } from "../constants/reportCatalog.constants";
import { getReportContext, reportContextOf } from "../contexts";

/**
 * Monta o CONTEÚDO do relatório (seções já em PT-BR, só os blocos pedidos — D7.3). A agregação de cada tipo mora no
 * adaptador do contexto (evento × apresentação). Nunca lança "pendente": bloco sem dado vira seção "Sem dados"/"Não se
 * aplica". Falha real (origem/projeto sumiu) lança e o processor marca o relatório como `failed` com a mensagem.
 */
export const aggregateReportData = async (report: ReportDocument): Promise<ReportContent> => {
    const adapter = getReportContext(reportContextOf(report));
    const definition = getReportTypeDefinition(adapter.context, report.type);
    const aggregate = adapter.aggregators[report.type];
    if (!definition || !aggregate) throw new BadRequestError(`Relatório do tipo "${report.type}" não é suportado neste contexto.`);

    return {
        title: report.title,
        subtitle: [adapter.originNameOf(report), definition.subtitle].filter(Boolean).join(" · ") || null,
        generatedAt: new Date().toISOString(),
        sections: await aggregate(report),
    };
};
