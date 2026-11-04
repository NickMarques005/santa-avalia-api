/**
 * Peças comuns aos construtores de seção (Fase 7): montagem na ordem do catálogo, ranking do escopo do relatório e
 * leitura das avaliações válidas por projeto. Tudo PURO — o que vem do Mongo chega por parâmetro.
 */
import { ReportBlockDefinition } from "@app-types/features/report/report.types";
import { ReportType } from "@app-types/models/report.model.types";
import { REPORT_BLOCK_CATALOG } from "../constants/reportBlockCatalog.constants";
import { ReportColumn, ReportKeyValueEntry, ReportRow, ReportSection } from "../documents/reportDocument.types";
import {
    ConsolidationEvaluationInput,
    ConsolidationMethod,
    pickEffectiveRound,
    isValidEvaluation,
    rankResults,
} from "@domains/evaluations/utils/consolidation/consolidation.helper";
import { mean, roundTo } from "../helpers/reportStats.helper";

/** Um bloco do catálogo vira uma ou mais seções (ex.: uma por avaliação do projeto). */
export type BlockBuilder = (definition: ReportBlockDefinition) => ReportSection | ReportSection[];

/**
 * Seções na ORDEM DO CATÁLOGO (o usuário nunca reordena) e SÓ as pedidas em `report.blocks` — os renderizadores não
 * filtram mais nada. `requested === undefined` = todas (relatório antigo sem `blocks` gravado); `[]` = só o resumo.
 */
export const assembleSections = (
    type: ReportType,
    requested: string[] | undefined,
    summary: ReportSection,
    builders: Record<string, BlockBuilder>,
): ReportSection[] => {
    const catalog = REPORT_BLOCK_CATALOG[type];
    const wanted = new Set(requested ?? catalog.map((block) => block.id));
    const sections: ReportSection[] = [summary];
    for (const definition of catalog) {
        if (!wanted.has(definition.id)) continue;
        const build = builders[definition.id];
        if (build) sections.push(...[build(definition)].flat());
    }
    return sections;
};

export const METHOD_LABEL: Record<ConsolidationMethod, string> = {
    simpleMean: "Média simples entre os avaliadores",
    weightedMean: "Média ponderada pelo peso de cada avaliador",
};

export interface RankingBase {
    projectId: string;
    name: string;
    finalPercentage: number | null;
    displayScore: number | null;
    displayMaxScore: number;
    evaluationsCount: number;
    /** A nota mudou depois do encerramento (descartar/restaurar avaliação) — Fase 5. */
    revised: boolean;
    disciplineIds: string[];
}

export type RankingRow = RankingBase & { rank: number | null; tied: boolean };

/** Mesmo critério da tela de resultados (Fase 4b): maior percentual primeiro, empate divide a posição ("1, 1, 3"). */
export const rankRows = (rows: RankingBase[]): RankingRow[] => rankResults(rows).map(({ item, rank, tied }) => ({ ...item, rank, tied }));

/** Escala de exibição comum a todos os projetos com nota — `null` quando misturam escalas (aí só o percentual é comparável). */
export const commonScale = (rows: Pick<RankingBase, "displayScore" | "displayMaxScore">[]): number | null => {
    const scales = new Set(rows.filter((row) => row.displayScore !== null).map((row) => row.displayMaxScore));
    return scales.size === 1 ? Array.from(scales)[0] : null;
};

export interface ScoreSummary {
    graded: number;
    averagePercent: number | null;
    highestPercent: number | null;
    lowestPercent: number | null;
    /** Só com escala comum. */
    averageScore: number | null;
    scale: number | null;
}

export const summarizeScores = (rows: RankingBase[]): ScoreSummary => {
    const graded = rows.filter((row) => row.finalPercentage !== null);
    const percents = graded.map((row) => row.finalPercentage as number);
    const scale = commonScale(rows);
    return {
        graded: graded.length,
        averagePercent: mean(percents),
        highestPercent: percents.length > 0 ? roundTo(Math.max(...percents)) : null,
        lowestPercent: percents.length > 0 ? roundTo(Math.min(...percents)) : null,
        averageScore: scale !== null ? mean(graded.map((row) => row.displayScore as number)) : null,
        scale,
    };
};

export const rankingObservation = (row: Pick<RankingRow, "rank" | "tied" | "revised" | "finalPercentage">): string | null => {
    const parts: string[] = [];
    if (row.finalPercentage === null) parts.push("Sem nota (fora do ranking)");
    if (row.tied) parts.push("Empate");
    if (row.revised) parts.push("Nota revisada após o encerramento");
    return parts.length > 0 ? parts.join("; ") : null;
};

export const RANKING_COLUMNS: ReportColumn[] = [
    { key: "rank", label: "Posição", kind: "integer", align: "center", weight: 0.7 },
    { key: "project", label: "Projeto", weight: 3 },
    { key: "disciplines", label: "Disciplinas", weight: 2 },
    { key: "score", label: "Nota", kind: "score", align: "right", weight: 0.8 },
    { key: "percent", label: "Percentual", kind: "percent", align: "right", weight: 0.9 },
    { key: "evaluations", label: "Avaliações", kind: "integer", align: "right", weight: 0.9 },
    { key: "note", label: "Observação", weight: 2 },
];

export const rankingTableRow = (row: RankingRow, disciplineNames: Map<string, string>): ReportRow => ({
    rank: row.rank,
    project: row.name,
    disciplines: row.disciplineIds.map((id) => disciplineNames.get(id)).filter(Boolean).join(", ") || null,
    score: row.displayScore,
    percent: row.finalPercentage,
    evaluations: row.evaluationsCount,
    note: rankingObservation(row),
});

export const kv = (label: string, value: ReportKeyValueEntry["value"], kind?: ReportKeyValueEntry["kind"]): ReportKeyValueEntry => ({
    label,
    value,
    kind,
});

export interface EffectiveEvaluationRow {
    id: string;
    projectId: string;
    formAssignmentId: string;
    evaluatorId: string;
    round: number;
    finalPercentage: number | null;
    discarded: boolean;
}

/**
 * Avaliações que ENTRAM na nota (válidas, no round efetivo de cada vínculo formulário × projeto), por projeto — a mesma
 * seleção da consolidação (Fase 4b). Base do desvio padrão e da comparação por critério do comparativo.
 */
export const validEvaluationsByProject = (rows: EffectiveEvaluationRow[]): Map<string, EffectiveEvaluationRow[]> => {
    const byAssignment = new Map<string, EffectiveEvaluationRow[]>();
    for (const row of rows) {
        const list = byAssignment.get(row.formAssignmentId) ?? [];
        list.push(row);
        byAssignment.set(row.formAssignmentId, list);
    }

    const result = new Map<string, EffectiveEvaluationRow[]>();
    for (const list of byAssignment.values()) {
        const inputs: ConsolidationEvaluationInput[] = list.map((row) => ({
            id: row.id,
            evaluatorId: row.evaluatorId,
            round: row.round,
            finalPercentage: row.finalPercentage,
            discarded: row.discarded,
        }));
        const round = pickEffectiveRound(inputs);
        if (round === null) continue;
        for (const row of list) {
            if (row.round !== round || !isValidEvaluation(row)) continue;
            const values = result.get(row.projectId) ?? [];
            values.push(row);
            result.set(row.projectId, values);
        }
    }
    return result;
};

export const validPercentagesByProject = (rows: EffectiveEvaluationRow[]): Map<string, number[]> =>
    new Map(Array.from(validEvaluationsByProject(rows).entries()).map(([projectId, valid]) => [projectId, valid.map((row) => row.finalPercentage as number)]));

/** Desvio em percentual → pontos da escala de exibição do projeto. */
export const percentSpreadToPoints = (spreadPercent: number | null, displayMaxScore: number): number | null =>
    spreadPercent === null ? null : roundTo((spreadPercent * displayMaxScore) / 100);

/**
 * Lê um parâmetro de bloco (`blockParams`). No documento do Mongoose o campo é um `Map` (`type: Map`) — acessar
 * `params["top_n_highlight"]` nele devolve `undefined`; num objeto puro (testes, jobs) é acesso direto. Aceita os dois.
 */
export const readBlockParam = (params: unknown, key: string): number | undefined => {
    const raw = params instanceof Map ? params.get(key) : (params as Record<string, unknown> | null | undefined)?.[key];
    return typeof raw === "number" && Number.isFinite(raw) ? raw : undefined;
};
