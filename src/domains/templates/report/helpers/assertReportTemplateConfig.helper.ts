import { GroupByType, ReportType } from "@app-types/models/report.model.types";
import { BadRequestError } from "@utils/errors";
import { getReportBlockCatalog } from "@domains/reports/constants/reportBlockCatalog.constants";

export interface ReportTemplateConfig {
  reportType: ReportType;
  blocks?: string[];
  blockParams?: Record<string, number>;
  groupBy?: GroupByType;
}

/**
 * Mesmas regras de `POST /reports/generate` (catálogo por tipo, agrupamento só onde há ranking),
 * checadas ao SALVAR o template — assim ele nunca nasce impossível de aplicar. Blocos de gráfico
 * ficam: em CSV o gerador os descarta sozinho na hora de gerar.
 */
export const assertReportTemplateConfig = ({ reportType, blocks, blockParams, groupBy }: ReportTemplateConfig): void => {
  const catalog = getReportBlockCatalog(reportType);
  const known = new Set(catalog.map((b) => b.id));

  for (const id of blocks ?? []) {
    if (!known.has(id)) throw new BadRequestError(`Bloco "${id}" não pertence ao catálogo do tipo "${reportType}".`);
  }

  for (const key of Object.keys(blockParams ?? {})) {
    const block = catalog.find((b) => b.id === key);
    if (!block?.param) throw new BadRequestError(`Parâmetro "${key}" não se aplica ao tipo "${reportType}".`);
    const value = blockParams![key];
    if (value < block.param.min || value > block.param.max) {
      throw new BadRequestError(`Parâmetro "${key}" deve estar entre ${block.param.min} e ${block.param.max}.`);
    }
  }

  if (groupBy && reportType !== "event" && reportType !== "comparative") {
    throw new BadRequestError(`Agrupamento não se aplica ao tipo "${reportType}".`);
  }
};
