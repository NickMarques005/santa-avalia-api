import { situationOf } from "@domains/presentations/helpers/presentationResults.helper";
import { getReportBlockCatalog } from "../../constants/reportCatalog.constants";
import { ReportSection, infoNote, noDataSection, notApplicableSection } from "../../documents/reportDocument.types";
import { BlockBuilder, ORIGIN_NOUN, assembleSections, kv } from "../shared/reportBlocks.shared";
import {
    AverageReference,
    ProjectFormsView,
    averageComparisonBlock,
    evaluationsDetailBlock,
    evaluatorFeedbackBlock,
    perEvaluatorGradesBlock,
    scoreChartBlock,
    sectionBreakdownBlock,
    stdDeviationBlock,
} from "../shared/projectForms.blocks";
import { EvaluationTimeData, NO_EVALUATION_TIME, projectEvaluationTimeBlock } from "../shared/evaluationTime.blocks";
import { PresentationProjectResult, PresentationScale, calculationLabel, formGradeColumns, formGradeRows, gradeToPercent, scaleSuffix } from "./presentationBlocks.shared";

export interface PresentationProjectReportInput {
    presentationName: string;
    scale: PresentationScale;
    /** O projeto no resultado oficial. */
    project: PresentationProjectResult;
    memberNames: string[];
    disciplineNames: string[];
    /** Projetos com nota na apresentação — o "de N" da posição. */
    rankedCount: number;
    /** Formulários com avaliações enviadas, por avaliador (nomes sempre visíveis — D4). */
    forms: ProjectFormsView;
    /** Médias da apresentação e das disciplinas do projeto, em percentual. */
    averages: AverageReference[];
    /** Cronômetro das avaliações enviadas do projeto. */
    time?: EvaluationTimeData;
}

export const buildPresentationProjectReportSections = (input: PresentationProjectReportInput, requested: string[] | undefined): ReportSection[] => {
    const { scale, project } = input;
    const percent = gradeToPercent(project.grade, scale);
    const position = project.position === null ? "Sem nota (fora do ranking)" : `${project.position}º de ${input.rankedCount}`;

    const summary: ReportSection = {
        id: "summary",
        title: "Informações gerais",
        parts: [
            {
                type: "keyValue",
                entries: [
                    kv("Projeto", project.name),
                    kv(ORIGIN_NOUN.presentation.label, input.presentationName),
                    kv("Integrantes", input.memberNames.join(", ") || null),
                    kv("Disciplinas", input.disciplineNames.join(", ") || null),
                    kv(`Nota final ${scaleSuffix(scale)}`, project.grade, "score"),
                    kv("Percentual", percent, "percent"),
                    kv("Posição na apresentação", position),
                    ...(scale.passingGrade !== null ? [kv("Situação", situationOf(project.grade, scale.passingGrade))] : []),
                    kv("Cálculo da nota", calculationLabel(scale)),
                    kv("Avaliações enviadas", `${project.submittedCount} de ${project.totalCount}`),
                ],
            },
        ],
    };

    const builders: Record<string, BlockBuilder> = {
        per_evaluator_grades: (definition) => perEvaluatorGradesBlock(definition, input.forms),
        evaluations_detail: (definition) => evaluationsDetailBlock(definition, input.forms),

        form_grades: (definition) => {
            if (project.forms.length === 0) return noDataSection(definition.id, definition.label, "o projeto não tem formulário vinculado.");
            return {
                id: definition.id,
                title: definition.label,
                parts: [
                    {
                        type: "table",
                        columns: formGradeColumns(scale, false),
                        rows: [...formGradeRows(project, scale, false), { form: "Nota final do projeto", grade: project.grade, points: project.grade }],
                        totalRows: [project.forms.length],
                    },
                    infoNote("A nota final é a soma dos pontos de cada formulário (nota × participação). Formulário sem nota fica fora da conta."),
                ],
            };
        },

        section_breakdown: (definition) => sectionBreakdownBlock(definition, input.forms),
        std_deviation: (definition) => stdDeviationBlock(definition, input.forms),
        evaluator_feedback: (definition) => evaluatorFeedbackBlock(definition, input.forms),
        evaluation_time: (definition) => projectEvaluationTimeBlock(definition, input.time ?? NO_EVALUATION_TIME),
        presentation_average_comparison: (definition) => averageComparisonBlock(definition, percent, input.averages),

        attention_flag: (definition) => {
            if (scale.passingGrade === null) return notApplicableSection(definition.id, definition.label, "a apresentação não define nota de corte.");
            if (project.grade === null) return noDataSection(definition.id, definition.label, "o projeto não tem nota.");
            return {
                id: definition.id,
                title: definition.label,
                parts: [
                    {
                        type: "keyValue",
                        entries: [
                            kv("Situação", situationOf(project.grade, scale.passingGrade)),
                            kv(`Nota ${scaleSuffix(scale)}`, project.grade, "score"),
                            kv("Nota de corte", scale.passingGrade, "score"),
                            kv("Diferença", Math.round((project.grade - scale.passingGrade) * 100) / 100, "score"),
                        ],
                    },
                ],
            };
        },

        score_chart: (definition) => scoreChartBlock(definition, input.forms),
    };

    return assembleSections(getReportBlockCatalog("presentation", "project"), requested, summary, builders);
};
