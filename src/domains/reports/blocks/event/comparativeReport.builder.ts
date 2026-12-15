import { getReportBlockCatalog } from "../../constants/reportCatalog.constants";
import { ReportColumn, ReportRow, ReportSection, infoNote, noDataSection } from "../../documents/reportDocument.types";
import { findBelowReference, groupByDiscipline, populationStdDev } from "../../helpers/reportStats.helper";
import {
    BlockBuilder,
    METHOD_LABEL,
    GradeRow,
    assembleSections,
    kv,
    percentSpreadToPoints,
    sortGradeRows,
    gradeObservation,
    summarizeScores,
} from "../shared/reportBlocks.shared";
import { CriteriaForm, awardsBlock, criteriaComparisonBlock, disciplineNameMap, formScoreCells, formScoreColumns } from "../shared/projectsScope.blocks";
import { EventReportInput, buildScopedRows, toEventScopeView } from "./eventReport.builder";

export type ComparativeCriteriaForm = CriteriaForm;

export interface ComparativeReportInput extends EventReportInput {
    /** Percentuais das avaliações que entram na nota de cada projeto — base do desvio padrão. */
    validPercentagesByProject: Map<string, number[]>;
    /** Avaliações sinalizadas como destoantes (outlier) por projeto. */
    outlierCountByProject: Map<string, number>;

    /** Só é carregado quando o bloco `criteria_comparison` foi pedido. */
    criteriaForms?: ComparativeCriteriaForm[];
}

const COMPARATIVE_COLUMNS_HEAD: ReportColumn[] = [
    { key: "rank", label: "Posição", kind: "integer", align: "center", weight: 0.7 },
    { key: "project", label: "Projeto", weight: 3 },
    { key: "disciplines", label: "Disciplinas", weight: 2 },
];

const COMPARATIVE_COLUMNS_TAIL: ReportColumn[] = [
    { key: "score", label: "Nota", kind: "score", align: "right", weight: 0.8 },
    { key: "percent", label: "Percentual", kind: "percent", align: "right", weight: 0.9 },
    { key: "stdDev", label: "Desvio padrão", kind: "score", align: "right", weight: 1 },
    { key: "evaluations", label: "Avaliações", kind: "integer", align: "right", weight: 0.9 },
    { key: "note", label: "Observação", weight: 2 },
];

export const buildComparativeReportSections = (input: ComparativeReportInput, requested: string[] | undefined): ReportSection[] => {
    const rows = buildScopedRows(input);
    const names = disciplineNameMap(input.disciplines);
    const view = toEventScopeView(input, rows);
    const columns: ReportColumn[] = [...COMPARATIVE_COLUMNS_HEAD, ...formScoreColumns(view, new Set(rows.map((row) => row.projectId))), ...COMPARATIVE_COLUMNS_TAIL];

    const stdDevPoints = (row: GradeRow): number | null =>
        percentSpreadToPoints(populationStdDev(input.validPercentagesByProject.get(row.projectId) ?? []), row.displayMaxScore);

    const tableRow = (row: GradeRow): ReportRow => ({
        project: row.name,
        disciplines: row.disciplineIds.map((id) => names.get(id)).filter(Boolean).join(", ") || null,
        ...formScoreCells(view, row.projectId),
        score: row.displayScore,
        percent: row.finalPercentage,
        stdDev: stdDevPoints(row),
        evaluations: row.evaluationsCount,
        note: gradeObservation(row),
    });

    const summaryStats = summarizeScores(rows);
    const summary: ReportSection = {
        id: "summary",
        title: "Informações gerais",
        parts: [
            {
                type: "keyValue",
                entries: [
                    kv("Evento", input.eventName),
                    ...(input.filterDiscipline ? [kv("Disciplina", input.filterDiscipline.name)] : []),
                    kv("Situação do resultado", input.status === "final" ? "Final (evento encerrado)" : "Parcial (evento em andamento — pode mudar)"),
                    kv("Método de consolidação", METHOD_LABEL[input.method]),
                    kv("Projetos comparados", rows.length, "integer"),
                    kv("Projetos com nota", summaryStats.graded, "integer"),
                    kv("Projetos sem nota", rows.length - summaryStats.graded, "integer"),
                    kv("Nota média", summaryStats.averagePercent, "percent"),
                    kv("Maior nota", summaryStats.highestPercent, "percent"),
                    kv("Menor nota", summaryStats.lowestPercent, "percent"),
                ],
            },
        ],
    };

    // Tabela MANDATÓRIA do comparativo: nota, desvio padrão e nº de avaliações de cada projeto (sem posição).
    const gradesSection: ReportSection =
        rows.length === 0
            ? noDataSection("grades", "Notas dos projetos", "nenhum projeto no escopo deste relatório.")
            : {
                  id: "grades",
                  title: "Notas dos projetos",
                  parts: [
                      ...(input.groupBy === "discipline"
                          ? groupByDiscipline(rows, input.disciplines).flatMap((group) => [
                                { type: "heading" as const, text: group.name },
                                { type: "table" as const, columns, rows: sortGradeRows(group.items).map(tableRow) },
                            ])
                          : [{ type: "table" as const, columns, rows: rows.map(tableRow) }]),
                      infoNote(
                          "Desvio padrão = dispersão das notas dos avaliadores do projeto, em pontos da escala da nota (precisa de ao menos 2 avaliações válidas). Projetos em ordem alfabética.",
                      ),
                  ],
              };

    const builders: Record<string, BlockBuilder> = {
        awards: (definition) => awardsBlock(definition, view, input.awards),
        criteria_comparison: (definition) => criteriaComparisonBlock(definition, rows, input.criteriaForms ?? []),

        attention_flag: (definition) => {
            const flagged = rows
                .map((row) => {
                    const reasons: string[] = [];
                    for (const below of findBelowReference(input.perFormScoresByProject.get(row.projectId) ?? [], input.references)) {
                        reasons.push(`Abaixo da referência${below.formTitle ? ` de "${below.formTitle}"` : ""} (${below.score} < ${below.reference})`);
                    }
                    const outliers = input.outlierCountByProject.get(row.projectId) ?? 0;
                    if (outliers > 0) reasons.push(`${outliers} avaliação(ões) destoante(s) dos demais avaliadores`);
                    if (row.finalPercentage === null) reasons.push("Sem nota");
                    return { row, reasons };
                })
                .filter((entry) => entry.reasons.length > 0);

            if (flagged.length === 0) {
                return { id: definition.id, title: definition.label, parts: [infoNote("Nenhum projeto precisa de atenção neste escopo.")] };
            }
            return {
                id: definition.id,
                title: definition.label,
                parts: [
                    {
                        type: "table",
                        columns: [
                            { key: "project", label: "Projeto", weight: 3 },
                            { key: "percent", label: "Percentual", kind: "percent", align: "right", weight: 0.9 },
                            { key: "reasons", label: "Motivo", weight: 4 },
                        ],
                        rows: flagged.map(({ row, reasons }) => ({ project: row.name, percent: row.finalPercentage, reasons: reasons.join("; ") })),
                    },
                ],
            };
        },

        scatter_chart: (definition) => {
            const points = rows
                .filter((row) => row.finalPercentage !== null)
                .map((row) => ({ label: row.name, x: row.evaluationsCount, y: row.finalPercentage as number }));
            if (points.length === 0) return noDataSection(definition.id, definition.label, "nenhum projeto tem nota ainda.");
            return {
                id: definition.id,
                title: definition.label,
                parts: [
                    { type: "scatterChart", title: "Nota × número de avaliações", points, xLabel: "Avaliações", yLabel: "Nota (%)", yMax: 100 },
                    infoNote("Projetos com poucas avaliações têm nota menos confiável."),
                ],
            };
        },
    };

    // A tabela de notas é MANDATÓRIA: vem logo depois do resumo, antes das peças opcionais.
    const [head, ...optional] = assembleSections(getReportBlockCatalog("event", "comparative"), requested, summary, builders);
    return [head, gradesSection, ...optional];
};
