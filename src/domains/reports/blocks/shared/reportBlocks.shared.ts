/**
 * Peças comuns aos construtores de seção: montagem na ordem do catálogo, notas do escopo do relatório e
 * leitura das avaliações válidas por projeto. Tudo PURO — o que vem do Mongo chega por parâmetro.
 */
import { ReportBlockDefinition } from "@app-types/features/report/report.types";
import { ReportContext } from "@domains/reports/models/report.model.types";
import { ReportColumn, ReportKeyValueEntry, ReportRow, ReportSection } from "../../documents/reportDocument.types";
import {
    ConsolidationMethod,
    isValidEvaluation,
} from "@domains/evaluations/utils/consolidation/consolidation.helper";
import { mean, roundTo } from "../../helpers/reportStats.helper";

/** Um bloco do catálogo vira uma ou mais seções (ex.: uma por avaliação do projeto). */
export type BlockBuilder = (definition: ReportBlockDefinition) => ReportSection | ReportSection[];

/**
 * Seções na ORDEM DO CATÁLOGO (o usuário nunca reordena) e SÓ as pedidas em `report.blocks` — os renderizadores não
 * filtram mais nada. `requested === undefined` = todas (relatório antigo sem `blocks` gravado); `[]` = só o resumo.
 */
export const assembleSections = (
    catalog: ReportBlockDefinition[],
    requested: string[] | undefined,
    summary: ReportSection,
    builders: Record<string, BlockBuilder>,
): ReportSection[] => {
    const wanted = new Set(requested ?? catalog.map((block) => block.id));
    const sections: ReportSection[] = [summary];
    for (const definition of catalog) {
        if (!wanted.has(definition.id)) continue;
        const build = builders[definition.id];
        if (build) sections.push(...[build(definition)].flat());
    }
    return sections;
};

/** Como os textos dos blocos citam a origem ("o evento não tem disciplinas", "Toda a apresentação"). */
export interface OriginNoun {
    /** "Evento" — rótulo no resumo. */
    label: string;
    /** "o evento" */
    the: string;
    /** "Todo o evento" */
    whole: string;
}

export const ORIGIN_NOUN: Record<ReportContext, OriginNoun> = {
    event: { label: "Evento", the: "o evento", whole: "Todo o evento" },
    presentation: { label: "Apresentação", the: "a apresentação", whole: "Toda a apresentação" },
};

export const METHOD_LABEL: Record<ConsolidationMethod, string> = {
    simpleMean: "Média simples entre os avaliadores",
    weightedMean: "Média ponderada pelo peso de cada avaliador",
};

export interface GradeRowBase {
    projectId: string;
    name: string;
    finalPercentage: number | null;
    displayScore: number | null;
    displayMaxScore: number;
    evaluationsCount: number;
    /** A nota mudou depois do encerramento (descartar/restaurar avaliação). */
    revised: boolean;
    disciplineIds: string[];
}

export type GradeRow = GradeRowBase;

/** Relatório não tem posição: projetos em ordem alfabética (a premiação é que destaca). */
export const sortGradeRows = (rows: GradeRowBase[]): GradeRow[] =>
    [...rows].sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }));

/** Escala de exibição comum a todos os projetos com nota — `null` quando misturam escalas (aí só o percentual é comparável). */
export const commonScale = (rows: Pick<GradeRowBase, "displayScore" | "displayMaxScore">[]): number | null => {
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

export const summarizeScores = (rows: GradeRowBase[]): ScoreSummary => {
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

export const gradeObservation = (row: Pick<GradeRow, "revised" | "finalPercentage">): string | null => {
    const parts: string[] = [];
    if (row.finalPercentage === null) parts.push("Sem nota");
    if (row.revised) parts.push("Nota revisada após o encerramento");
    return parts.length > 0 ? parts.join("; ") : null;
};

export const GRADE_COLUMNS: ReportColumn[] = [
    { key: "project", label: "Projeto", weight: 3 },
    { key: "disciplines", label: "Disciplinas", weight: 2 },
    { key: "score", label: "Nota", kind: "score", align: "right", weight: 0.8 },
    { key: "percent", label: "Percentual", kind: "percent", align: "right", weight: 0.9 },
    { key: "evaluations", label: "Avaliações", kind: "integer", align: "right", weight: 0.9 },
    { key: "note", label: "Observação", weight: 2 },
];

export const gradeTableRow = (row: GradeRow, disciplineNames: Map<string, string>): ReportRow => ({
    project: row.name,
    disciplines: row.disciplineIds.map((id) => disciplineNames.get(id)).filter(Boolean).join(", ") || null,
    score: row.displayScore,
    percent: row.finalPercentage,
    evaluations: row.evaluationsCount,
    note: gradeObservation(row),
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
    finalPercentage: number | null;
    discarded: boolean;
}

/**
 * Avaliações que ENTRAM na nota (válidas), por projeto — a mesma seleção da consolidação. Base do desvio padrão e da comparação por critério do comparativo.
 */
export const validEvaluationsByProject = (rows: EffectiveEvaluationRow[]): Map<string, EffectiveEvaluationRow[]> => {
    const result = new Map<string, EffectiveEvaluationRow[]>();
    for (const row of rows) {
        if (!isValidEvaluation(row)) continue;
        const values = result.get(row.projectId) ?? [];
        values.push(row);
        result.set(row.projectId, values);
    }
    return result;
};

export const validPercentagesByProject = (rows: EffectiveEvaluationRow[]): Map<string, number[]> =>
    new Map(Array.from(validEvaluationsByProject(rows).entries()).map(([projectId, valid]) => [projectId, valid.map((row) => row.finalPercentage as number)]));

/** Desvio em percentual → pontos da escala de exibição do projeto. */
export const percentSpreadToPoints = (spreadPercent: number | null, displayMaxScore: number): number | null =>
    spreadPercent === null ? null : roundTo((spreadPercent * displayMaxScore) / 100);

