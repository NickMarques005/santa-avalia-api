import type { IFormSection } from "@domains/forms/models/form.model.types";
import type { IEvaluationAnswer } from "@domains/evaluations/models/evaluation.model.types";
import { calculateFormScore } from "@domains/evaluations/utils/scoring/scoreCalculator";
import type { GradeMode } from "@domains/evaluations/utils/scoring/gradeMode.helper";
import { ReportSection, infoNote, noDataSection, notApplicableSection } from "../../documents/reportDocument.types";
import { roundTo } from "../../helpers/reportStats.helper";
import { ReportContext } from "@domains/reports/models/report.model.types";
import { getReportBlockCatalog } from "../../constants/reportCatalog.constants";
import { BlockBuilder, ORIGIN_NOUN, assembleSections, kv } from "./reportBlocks.shared";
import { buildEvaluationDetailParts } from "./evaluationDetail.helper";
import { EvaluationTimeData, NO_EVALUATION_TIME, singleEvaluationTimeBlock } from "./evaluationTime.blocks";

/** O mesmo relatório serve ao evento e à apresentação — só o rótulo da origem e o catálogo mudam. */
export interface EvaluationReportInput {
    context: ReportContext;
    /** Nome do evento ou da apresentação. */
    originName: string;
    projectName: string;
    /** Já anonimizado quando o evento é anônimo. */
    evaluatorLabel: string;
    anonymous: boolean;
    formTitle: string | null;
    status: string;
    /** Iniciada depois do fim da sessão do vínculo (respondida com atraso). */
    startedLate?: boolean;
    discarded: boolean;
    gradeMode: GradeMode;
    gradeSource: "calculated" | "manual" | null;
    maxScore: number;
    finalGrade: number | null;
    finalPercentage: number | null;
    submittedAt: string | null;
    generalFeedback: string | null;
    sections: IFormSection[];
    answers: IEvaluationAnswer[];
    /** Avaliações válidas do mesmo vínculo (esta inclusive); `null` = só esta. */
    groupComparison: { count: number; averageGrade: number | null; averagePercentage: number | null } | null;
    /** Cronômetro desta avaliação (`records` com no máximo uma). */
    time?: EvaluationTimeData;
}

const STATUS_LABEL: Record<string, string> = {
    scheduled: "Agendada",
    available: "Disponível",
    in_progress: "Em andamento",
    completed: "Concluída",
    not_evaluated: "Não realizada",
    no_show: "Ausência",
};

const statusLabel = (input: Pick<EvaluationReportInput, "status" | "startedLate">): string => {
    const label = STATUS_LABEL[input.status] ?? input.status;
    return input.status === "completed" && input.startedLate ? `${label} (enviada com atraso)` : label;
};

const GRADE_SOURCE_LABEL = { calculated: "Calculada pelo formulário", manual: "Informada pelo avaliador" } as const;

export const buildEvaluationReportSections = (input: EvaluationReportInput, requested: string[] | undefined): ReportSection[] => {
    const calculated = input.gradeMode === "calculated";
    const score = calculated ? calculateFormScore(input.sections, input.answers, input.maxScore) : null;

    const summary: ReportSection = {
        id: "summary",
        title: "Resumo da avaliação",
        parts: [
            {
                type: "keyValue",
                entries: [
                    kv("Projeto", input.projectName),
                    kv(ORIGIN_NOUN[input.context].label, input.originName),
                    kv("Avaliador", input.evaluatorLabel),
                    kv("Formulário", input.formTitle),
                    kv("Situação", input.discarded ? "Descartada (não conta na nota do projeto)" : statusLabel(input)),
                    kv(`Nota (escala 0–${input.maxScore})`, input.finalGrade, "score"),
                    kv("Percentual", input.finalPercentage, "percent"),
                    kv("Origem da nota", input.gradeSource ? GRADE_SOURCE_LABEL[input.gradeSource] : null),
                    // A hora do envio identificaria o avaliador num evento anônimo.
                    ...(input.anonymous ? [] : [kv("Enviada em", input.submittedAt, "date" as const)]),
                ],
            },
        ],
    };

    const builders: Record<string, BlockBuilder> = {
        answers_breakdown: (definition) => {
            const parts = buildEvaluationDetailParts(input);
            if (parts.length === 0) return noDataSection(definition.id, definition.label, "o formulário não tem questões.");
            return { id: definition.id, title: definition.label, parts };
        },

        section_breakdown: (definition) => {
            if (input.gradeMode === "manual") return notApplicableSection(definition.id, definition.label, "a nota desta avaliação foi informada manualmente, sem pontuação por seção.");
            if (!score || !score.gradable) return notApplicableSection(definition.id, definition.label, "o formulário não produz nota.");
            return {
                id: definition.id,
                title: definition.label,
                parts: [
                    {
                        type: "table",
                        columns: [
                            { key: "section", label: "Seção", weight: 3 },
                            { key: "points", label: "Pontos", kind: "score", align: "right" },
                            { key: "max", label: "Máximo", kind: "score", align: "right" },
                            { key: "percent", label: "Aproveitamento", kind: "percent", align: "right" },
                        ],
                        rows: score.sectionsScore.map((section, index) => ({
                            section: section.sectionTitle?.trim() || `Seção ${index + 1}`,
                            points: roundTo(section.earnedPoints),
                            max: section.maxPoints,
                            percent: roundTo(section.percentage, 1),
                        })),
                    },
                ],
            };
        },

        form_average_comparison: (definition) => {
            if (!input.groupComparison || input.groupComparison.count < 2) {
                return notApplicableSection(definition.id, definition.label, "só há uma avaliação válida neste formulário — não há com quem comparar.");
            }
            if (input.finalGrade === null) return notApplicableSection(definition.id, definition.label, "esta avaliação não tem nota.");
            const { averageGrade, averagePercentage, count } = input.groupComparison;
            return {
                id: definition.id,
                title: definition.label,
                parts: [
                    {
                        type: "table",
                        columns: [
                            { key: "reference", label: "", weight: 3 },
                            { key: "grade", label: `Nota (de ${input.maxScore})`, kind: "score", align: "right" },
                            { key: "percent", label: "Percentual", kind: "percent", align: "right" },
                        ],
                        rows: [
                            { reference: "Esta avaliação", grade: input.finalGrade, percent: input.finalPercentage },
                            { reference: `Média das ${count} avaliações válidas`, grade: averageGrade, percent: averagePercentage },
                            {
                                reference: "Diferença",
                                grade: averageGrade === null ? null : roundTo(input.finalGrade - averageGrade),
                                percent: averagePercentage === null || input.finalPercentage === null ? null : roundTo(input.finalPercentage - averagePercentage, 1),
                            },
                        ],
                    },
                ],
            };
        },

        evaluation_time: (definition) => singleEvaluationTimeBlock(definition, input.time ?? NO_EVALUATION_TIME),

        evaluator_feedback: (definition) => {
            if (!input.generalFeedback?.trim()) return noDataSection(definition.id, definition.label, "o avaliador não deixou comentário geral.");
            return { id: definition.id, title: definition.label, parts: [{ type: "paragraphs", items: [input.generalFeedback.trim()] }, ...(input.anonymous ? [infoNote("Avaliação anônima: o nome do avaliador não é divulgado.")] : [])] };
        },
    };

    return assembleSections(getReportBlockCatalog(input.context, "evaluation"), requested, summary, builders);
};
