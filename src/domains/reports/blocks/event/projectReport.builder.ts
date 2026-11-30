import type { IEvaluationAnswer } from "@domains/evaluations/models/evaluation.model.types";
import type { IFormSection } from "@domains/forms/models/form.model.types";
import type { ConsolidatedResultDto, ProjectResultDto } from "@domains/evaluations/dtos/consolidation.dto";
import { MIN_EVALUATIONS_FOR_OUTLIER } from "@domains/evaluations/utils/consolidation/consolidation.helper";
import type { GradeMode } from "@domains/evaluations/utils/scoring/gradeMode.helper";
import { getReportBlockCatalog } from "../../constants/reportCatalog.constants";
import { ReportPart, ReportRow, ReportSection, infoNote, notApplicableSection } from "../../documents/reportDocument.types";
import { FormReference, findBelowReference, hasAnyReference } from "../../helpers/reportStats.helper";
import { BlockBuilder, METHOD_LABEL, ORIGIN_NOUN, assembleSections, kv } from "../shared/reportBlocks.shared";
import type { SectionAverage } from "../shared/sectionAverages.helper";
import { EvaluationTimeData, NO_EVALUATION_TIME, projectEvaluationTimeBlock } from "../shared/evaluationTime.blocks";

import {
    ProjectFormView,
    ProjectFormsView,
    averageComparisonBlock,
    evaluationsDetailBlock,
    evaluatorFeedbackBlock,
    formLabel,
    gradeGuard,
    perEvaluatorGradesBlock,
    scoreChartBlock,
    sectionBreakdownBlock,
    stdDeviationBlock,
} from "../shared/projectForms.blocks";

export interface ProjectReportForm {
    formId: string;
    formTitle: string | null;
    maxScore: number;
    gradeMode: GradeMode;
    /** Peso do formulário no resultado do projeto (0–100, renormalizado). */
    relativeWeight: number;
    score: number;
    percentage: number;
    evaluationsCount: number;
    discardedCount: number;
    consolidated: ConsolidatedResultDto | null;
    /** `null` = sem detalhamento por critério (nota informada manualmente). */
    sections: SectionAverage[] | null;
    /** Estrutura do formulário (seções e questões) — base da tabela de respostas de cada avaliação. */
    formSections: IFormSection[];
}

export interface ProjectReportInput {
    eventName: string;
    project: { name: string; memberNames: string[]; disciplineNames: string[] };
    /** `evaluation.anonymous` — esconde o nome de quem avaliou. */
    anonymous: boolean;
    labelEvaluator: (evaluatorId: string) => string;
    result: ProjectResultDto;
    forms: ProjectReportForm[];
    /** Respostas de cada avaliação (por id) — só as que aparecem em `forms[].consolidated.entries`. */
    answersByEvaluation: Map<string, IEvaluationAnswer[]>;
    /** Avaliações concluídas do projeto (com ou sem nota) — separa "sem avaliação" de "formulário sem nota". */
    completedEvaluations: number;
    outlierThresholdPoints: number | null;
    references: Map<string, FormReference>;
    /** Cronômetro das avaliações válidas do projeto. */
    time?: EvaluationTimeData;
    eventComparison: {
        eventAveragePercent: number | null;
        eventGradedProjects: number;
        disciplines: { name: string; averagePercent: number | null; gradedProjects: number }[];
    };
}

/** O formulário consolidado do evento na visão neutra dos blocos de projeto. */
const toFormView = (form: ProjectReportForm): ProjectFormView => ({
    formId: form.formId,
    formTitle: form.formTitle,
    maxScore: form.maxScore,
    gradeMode: form.gradeMode,
    entries: form.consolidated?.entries ?? [],
    average:
        form.consolidated && form.consolidated.finalGrade !== null
            ? { grade: form.consolidated.finalGrade, percentage: form.consolidated.finalPercentage, considered: form.consolidated.evaluationsConsidered }
            : null,
    weighted: form.consolidated?.effectiveMethod === "weightedMean",
    percentage: form.percentage,
    sections: form.sections,
    formSections: form.formSections,
});

const positionText = (result: ProjectResultDto): string => {
    if (result.rank === null) return "Sem nota (fora do ranking)";
    return `${result.rank}º de ${result.rankedCount}${result.tied ? " (empate)" : ""}`;
};

export const buildProjectReportSections = (input: ProjectReportInput, requested: string[] | undefined): ReportSection[] => {
    const { result, forms } = input;
    const discarded = forms.reduce((total, form) => total + form.discardedCount, 0);
    const scale = result.displayMaxScore;
    const view: ProjectFormsView = {
        forms: forms.map(toFormView),
        anonymous: input.anonymous,
        labelEvaluator: input.labelEvaluator,
        answersByEvaluation: input.answersByEvaluation,
        completedEvaluations: input.completedEvaluations,
    };

    const summary: ReportSection = {
        id: "summary",
        title: "Informações gerais",
        parts: [
            {
                type: "keyValue",
                entries: [
                    kv("Projeto", input.project.name),
                    kv("Evento", input.eventName),
                    kv("Integrantes", input.project.memberNames.join(", ") || null),
                    kv("Disciplinas", input.project.disciplineNames.join(", ") || null),
                    kv(`Nota final (escala 0–${scale})`, result.displayScore, "score"),
                    kv("Percentual", result.finalPercentage, "percent"),
                    kv("Posição no evento", positionText(result)),
                    kv("Método de consolidação", METHOD_LABEL[result.method]),
                    kv("Situação do resultado", result.status === "final" ? "Final (evento encerrado)" : "Parcial (evento em andamento — pode mudar)"),
                    kv("Avaliações consideradas", result.evaluationsCount, "integer"),
                    kv("Avaliações descartadas", discarded, "integer"),
                    ...(result.revised
                        ? [
                              kv(
                                  "Revisão após o encerramento",
                                  result.closingDisplayScore !== null
                                      ? `Nota revisada (era ${result.closingDisplayScore} no encerramento)`
                                      : "Nota revisada (não tinha nota no encerramento)",
                              ),
                          ]
                        : []),
                ],
            },
        ],
    };

    /** Consolidação das notas (mandatória, logo depois do resumo): nota de cada formulário e a nota final do projeto. */
    const consolidation: ReportSection | null =
        forms.length === 0
            ? null
            : {
                  id: "consolidation",
                  title: "Consolidação das notas",
                  parts: [
                      {
                          type: "table",
                          columns: [
                              { key: "form", label: "Formulário", weight: 3 },
                              { key: "evaluations", label: "Avaliações válidas", kind: "integer", align: "right", weight: 1 },
                              { key: "discarded", label: "Descartadas", kind: "integer", align: "right", weight: 1 },
                              { key: "score", label: "Nota (média)", kind: "score", align: "right", weight: 1 },
                              { key: "max", label: "Escala", kind: "score", align: "right", weight: 0.8 },
                              { key: "percent", label: "Percentual", kind: "percent", align: "right", weight: 1 },
                              { key: "weight", label: "Peso no resultado", kind: "percent", align: "right", weight: 1 },
                          ],
                          rows: [
                              ...forms.map((form) => ({
                                  form: formLabel(form),
                                  evaluations: form.evaluationsCount,
                                  discarded: form.discardedCount,
                                  score: form.score,
                                  max: form.maxScore,
                                  percent: form.percentage,
                                  weight: form.relativeWeight,
                              })),
                              {
                                  form: forms.length > 1 ? "Nota final do projeto (média ponderada dos formulários)" : "Nota final do projeto",
                                  evaluations: result.evaluationsCount,
                                  discarded,
                                  score: result.displayScore,
                                  max: scale,
                                  percent: result.finalPercentage,
                              },
                          ],
                          totalRows: [forms.length],
                      },
                      ...(forms.length > 1 ? [infoNote("A nota final é a média dos formulários ponderada pelo peso de cada um no resultado.")] : []),
                  ],
              };

    const builders: Record<string, BlockBuilder> = {
        per_evaluator_grades: (definition) => perEvaluatorGradesBlock(definition, view),
        evaluations_detail: (definition) => evaluationsDetailBlock(definition, view),
        section_breakdown: (definition) => sectionBreakdownBlock(definition, view),
        std_deviation: (definition) => stdDeviationBlock(definition, view),
        outliers: (definition) => {
            const blocked = gradeGuard(view, definition);
            if (blocked) return blocked;
            if (input.outlierThresholdPoints === null) {
                return notApplicableSection(definition.id, definition.label, "o evento não define um limite de desvio para sinalizar avaliações destoantes.");
            }
            const rows: ReportRow[] = forms.flatMap((form) =>
                (form.consolidated?.outliers ?? []).map((entry) => ({
                    form: formLabel(form),
                    evaluator: input.labelEvaluator(entry.evaluatorId),
                    grade: entry.grade,
                    deviation: entry.deviation,
                    status: entry.discarded ? "Descartada" : "Considerada na nota",
                })),
            );
            const tooFew = forms.some((form) => (form.consolidated?.entries.length ?? 0) < MIN_EVALUATIONS_FOR_OUTLIER);
            const parts: ReportPart[] =
                rows.length === 0
                    ? [infoNote(`Nenhuma avaliação destoou ${input.outlierThresholdPoints} ponto(s) ou mais da média.`)]
                    : [
                          {
                              type: "table",
                              columns: [
                                  { key: "form", label: "Formulário", weight: 2 },
                                  { key: "evaluator", label: "Avaliador", weight: 2 },
                                  { key: "grade", label: "Nota", kind: "score", align: "right" },
                                  { key: "deviation", label: "Desvio da média", kind: "score", align: "right" },
                                  { key: "status", label: "Situação", weight: 1.5 },
                              ],
                              rows,
                          },
                      ];
            parts.push(
                infoNote(
                    `Outlier = avaliação que se afasta ${input.outlierThresholdPoints} ponto(s) ou mais da média do formulário. Só sinaliza — o organizador decide se descarta.${
                        tooFew ? ` Com menos de ${MIN_EVALUATIONS_FOR_OUTLIER} avaliações concluídas não se sinaliza outlier.` : ""
                    }`,
                ),
            );
            return { id: definition.id, title: definition.label, parts };
        },

        evaluator_feedback: (definition) => evaluatorFeedbackBlock(definition, view),
        evaluation_time: (definition) => projectEvaluationTimeBlock(definition, input.time ?? NO_EVALUATION_TIME),
        event_average_comparison: (definition) =>
            averageComparisonBlock(definition, result.finalPercentage, [
                { reference: ORIGIN_NOUN.event.whole, averagePercent: input.eventComparison.eventAveragePercent, gradedProjects: input.eventComparison.eventGradedProjects },
                ...input.eventComparison.disciplines.map((discipline) => ({
                    reference: `Disciplina: ${discipline.name}`,
                    averagePercent: discipline.averagePercent,
                    gradedProjects: discipline.gradedProjects,
                })),
            ]),
        attention_flag: (definition) => {
            const blocked = gradeGuard(view, definition);
            if (blocked) return blocked;
            const projectReferences = new Map(forms.map((form) => [form.formId, input.references.get(form.formId) ?? { title: form.formTitle, reference: null }]));
            if (!hasAnyReference(projectReferences)) {
                return notApplicableSection(definition.id, definition.label, "nenhum formulário deste projeto define nota de referência.");
            }
            const below = findBelowReference(forms.map((form) => ({ formId: form.formId, score: form.score })), projectReferences);
            if (below.length === 0) {
                return { id: definition.id, title: definition.label, parts: [infoNote("Nenhum formulário ficou abaixo da nota de referência.")] };
            }
            return {
                id: definition.id,
                title: definition.label,
                parts: [
                    {
                        type: "table",
                        columns: [
                            { key: "form", label: "Formulário", weight: 3 },
                            { key: "score", label: "Nota", kind: "score", align: "right" },
                            { key: "reference", label: "Referência", kind: "score", align: "right" },
                            { key: "gap", label: "Diferença", kind: "score", align: "right" },
                        ],
                        rows: below.map((row) => ({ form: row.formTitle, score: row.score, reference: row.reference, gap: row.gap })),
                        highlightRows: below.map((_, index) => index),
                    },
                ],
            };
        },

        score_chart: (definition) => scoreChartBlock(definition, view),
    };

    const [head, ...optional] = assembleSections(getReportBlockCatalog("event", "project"), requested, summary, builders);
    return [head, ...(consolidation ? [consolidation] : []), ...optional];
};
