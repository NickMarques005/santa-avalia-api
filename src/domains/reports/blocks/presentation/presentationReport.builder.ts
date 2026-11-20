import { getReportBlockCatalog } from "../../constants/reportCatalog.constants";
import { ReportPart, ReportSection, infoNote, noDataSection, notApplicableSection } from "../../documents/reportDocument.types";
import { DisciplineRef } from "../../helpers/reportStats.helper";
import { BlockBuilder, ORIGIN_NOUN, assembleSections, kv, summarizeScores } from "../shared/reportBlocks.shared";
import {
    CriteriaForm,
    EvaluationCountRow,
    ScopeEvaluationRecord,
    ScopeView,
    criteriaComparisonBlock,
    disciplineBreakdownBlock,
    evaluationsListBlock,
    evaluatorParticipationBlock,
    projectRankingBlock,
    rankingTable,
    scoreDistributionBlock,
    topNBlock,
    unevaluatedProjectsBlock,
} from "../shared/projectsScope.blocks";
import {
    PresentationProjectResult,
    PresentationScale,
    calculationLabel,
    formGradeColumns,
    formGradeRows,
    scaleSuffix,
    situationExtension,
    toRankingRows,
} from "./presentationBlocks.shared";
import { EvaluationTimeData, NO_EVALUATION_TIME, overviewEvaluationTimeBlock } from "../shared/evaluationTime.blocks";


export interface PresentationReportInput {
    presentationName: string;
    finishedAt: string | null;
    scale: PresentationScale;
    /** Resultado oficial, na ordem do ranking (sem nota no fim). */
    projects: PresentationProjectResult[];
    disciplines: DisciplineRef[];
    filterDiscipline: DisciplineRef | null;
    groupBy: "project" | "discipline" | null;
    /** Avaliações enviadas, com a nota na escala da apresentação. */
    evaluationRecords: ScopeEvaluationRecord[];
    evaluationRows: EvaluationCountRow[];
    /** Nomes sempre visíveis: a apresentação não tem anonimato (D4). */
    evaluatorNames: Map<string, string | null>;
    topN: number;
    /** Só é carregado quando o bloco `evaluation_time` foi pedido. */
    time?: EvaluationTimeData;
    /** Só é carregado quando `criteria_comparison` foi pedido. */
    criteriaForms?: CriteriaForm[];
}

export const buildPresentationReportSections = (input: PresentationReportInput, requested: string[] | undefined): ReportSection[] => {
    const { scale } = input;
    const rows = toRankingRows(input.projects, scale, input.filterDiscipline?.id ?? null);
    const scopeIds = new Set(rows.map((row) => row.projectId));
    const scoped = input.projects.filter((project) => scopeIds.has(project.projectId));
    const graded = rows.filter((row) => row.finalPercentage !== null);

    const formTitles = new Map(input.projects.flatMap((project) => project.forms.map((form) => [form.formId, form.title] as const)));
    const view: ScopeView = {
        origin: ORIGIN_NOUN.presentation,
        rows,
        disciplines: input.disciplines,
        filterDiscipline: input.filterDiscipline,
        groupBy: input.groupBy,
        perFormScoresByProject: new Map(input.projects.map((project) => [project.projectId, project.forms.map((form) => ({ formId: form.formId, score: form.grade }))])),
        formTitles,
    };
    // O ranking mostra só quem tem nota (mesmo universo da aba Resultados); "sem avaliação" e disciplinas olham todos.
    const rankingView: ScopeView = { ...view, rows: graded };
    const extension = situationExtension(scale);

    const summaryStats = summarizeScores(rows);
    const submitted = scoped.reduce((total, project) => total + project.submittedCount, 0);
    const expected = scoped.reduce((total, project) => total + project.totalCount, 0);
    const passed = scale.passingGrade === null ? null : graded.filter((row) => (row.displayScore as number) >= (scale.passingGrade as number)).length;
    const summary: ReportSection = {
        id: "summary",
        title: "Informações gerais",
        parts: [
            {
                type: "keyValue",
                entries: [
                    kv("Apresentação", input.presentationName),
                    ...(input.filterDiscipline ? [kv("Disciplina", input.filterDiscipline.name)] : []),
                    kv("Encerrada em", input.finishedAt, "date"),
                    kv("Escala das notas", `0 a ${scale.maxGrade}`),
                    kv("Nota de corte", scale.passingGrade ?? "Sem nota de corte", scale.passingGrade === null ? undefined : "score"),
                    kv("Cálculo da nota", calculationLabel(scale)),
                    kv("Projetos", rows.length, "integer"),
                    kv("Projetos com nota", summaryStats.graded, "integer"),
                    kv("Projetos sem nota", rows.length - summaryStats.graded, "integer"),
                    ...(passed !== null ? [kv("Aprovados", passed, "integer" as const), kv("Reprovados", summaryStats.graded - passed, "integer" as const)] : []),
                    kv("Avaliações enviadas", `${submitted} de ${expected}`),
                    kv("Avaliadores", new Set(input.evaluationRecords.filter((record) => scopeIds.has(record.projectId)).map((record) => record.evaluatorId)).size, "integer"),
                    kv(`Nota média ${scaleSuffix(scale)}`, summaryStats.averageScore, "score"),
                    kv("Maior nota", summaryStats.highestPercent, "percent"),
                    kv("Menor nota", summaryStats.lowestPercent, "percent"),
                ],
            },
        ],
    };

    const builders: Record<string, BlockBuilder> = {
        project_ranking: (definition) => projectRankingBlock(definition, rankingView, extension),

        form_grades: (definition) => {
            const withForms = scoped.filter((project) => project.forms.length > 0);
            if (withForms.length === 0) return noDataSection(definition.id, definition.label, "nenhum projeto tem formulário vinculado.");
            return {
                id: definition.id,
                title: definition.label,
                parts: [
                    { type: "table", columns: formGradeColumns(scale, true), rows: withForms.flatMap((project) => formGradeRows(project, scale, true)) },
                    infoNote("A nota final do projeto é a soma dos pontos de cada formulário (nota × participação)."),
                ],
            };
        },

        evaluations_list: (definition) =>
            evaluationsListBlock(definition, view, {
                records: input.evaluationRecords,
                projectNames: new Map(input.projects.map((project) => [project.projectId, project.name])),
                evaluatorNames: input.evaluatorNames,
                anonymous: false,
                gradeLabel: `Nota ${scaleSuffix(scale)}`,
            }),

        score_distribution_chart: (definition) => scoreDistributionBlock(definition, view),

        evaluator_participation: (definition) =>
            evaluatorParticipationBlock(definition, view, {
                evaluationRows: input.evaluationRows,
                evaluatorNames: input.evaluatorNames,
                inProgress: false,
                showOpenClaims: true,
            }),

        evaluation_time: (definition) => overviewEvaluationTimeBlock(definition, input.time ?? NO_EVALUATION_TIME, scopeIds),

        unevaluated_projects: (definition) =>
            unevaluatedProjectsBlock(definition, view, new Set(scoped.filter((project) => project.submittedCount > 0).map((project) => project.projectId))),

        discipline_breakdown: (definition) => disciplineBreakdownBlock(definition, view),

        attention_flag: (definition) => {
            if (scale.passingGrade === null) return notApplicableSection(definition.id, definition.label, "a apresentação não define nota de corte.");
            const below = graded.filter((row) => (row.displayScore as number) < (scale.passingGrade as number));
            if (below.length === 0) {
                return { id: definition.id, title: definition.label, parts: [infoNote(`Nenhum projeto ficou abaixo da nota de corte (${scale.passingGrade}).`)] };
            }
            const parts: ReportPart[] = [
                {
                    type: "table",
                    columns: [
                        { key: "rank", label: "Posição", kind: "integer", align: "center", weight: 0.7 },
                        { key: "project", label: "Projeto", weight: 3 },
                        { key: "score", label: `Nota ${scaleSuffix(scale)}`, kind: "score", align: "right" },
                        { key: "gap", label: "Falta para o corte", kind: "score", align: "right" },
                    ],
                    rows: below.map((row) => ({
                        rank: row.rank,
                        project: row.name,
                        score: row.displayScore,
                        gap: Math.round(((scale.passingGrade as number) - (row.displayScore as number)) * 100) / 100,
                    })),
                },
            ];
            return { id: definition.id, title: definition.label, parts };
        },

        top_n_highlight: (definition) => topNBlock(definition, graded, input.topN, rankingTable(rankingView, extension)),

        criteria_comparison: (definition) => criteriaComparisonBlock(definition, rows, input.criteriaForms ?? []),
    };

    return assembleSections(getReportBlockCatalog("presentation", "presentation"), requested, summary, builders);
};
