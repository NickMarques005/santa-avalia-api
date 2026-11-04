import type { IFormSection } from "@app-types/models/form.model.types";
import type { IEvaluationAnswer } from "@app-types/models/evaluation.model.types";
import type { ConsolidatedResultDto, ProjectResultDto } from "@domains/evaluations/dtos/consolidation.dto";
import { MIN_EVALUATIONS_FOR_OUTLIER } from "@domains/evaluations/utils/consolidation/consolidation.helper";
import type { GradeMode } from "@domains/evaluations/utils/scoring/gradeMode.helper";
import { ReportRow, ReportSection, ReportPart, infoNote, mutedNote, noDataSection, notApplicableSection } from "../documents/reportDocument.types";
import { FormReference, findBelowReference, hasAnyReference, mean, populationStdDev, roundTo } from "../helpers/reportStats.helper";
import { BlockBuilder, METHOD_LABEL, assembleSections, kv } from "./reportBlocks.shared";
import { buildEvaluationDetailParts } from "./evaluationDetail.helper";

/** Aproveitamento médio de UMA seção/critério do formulário entre as avaliações válidas do projeto. */
export interface SectionAverage {
    sectionId: string;
    title: string;
    earnedAverage: number;
    maxPoints: number;
    percentAverage: number;
}

export interface ProjectReportForm {
    formId: string;
    formTitle: string | null;
    round: number;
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
    /** `evaluation.anonymous` — esconde o nome de quem avaliou (D7.5). */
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
    eventComparison: {
        eventAveragePercent: number | null;
        eventGradedProjects: number;
        disciplines: { name: string; averagePercent: number | null; gradedProjects: number }[];
    };
}

const formLabel = (form: ProjectReportForm): string => form.formTitle?.trim() || "Formulário sem título";

const positionText = (result: ProjectResultDto): string => {
    if (result.rank === null) return "Sem nota (fora do ranking)";
    return `${result.rank}º de ${result.rankedCount}${result.tied ? " (empate)" : ""}`;
};

export const buildProjectReportSections = (input: ProjectReportInput, requested: string[] | undefined): ReportSection[] => {
    const { result, forms } = input;
    const discarded = forms.reduce((total, form) => total + form.discardedCount, 0);
    const scale = result.displayMaxScore;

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
                              { key: "round", label: "Rodada", kind: "integer", align: "right", weight: 0.8 },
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
                                  round: form.round,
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

    /** Blocos que dependem de nota: sem formulário com nota não há o que calcular — e o motivo certo muda a mensagem. */
    const gradeGuard = (id: string, title: string): ReportSection | null => {
        if (forms.length > 0) return null;
        return input.completedEvaluations > 0
            ? notApplicableSection(id, title, "os formulários deste projeto não produzem nota.")
            : noDataSection(id, title, "o projeto ainda não tem avaliações concluídas.");
    };

    const builders: Record<string, BlockBuilder> = {
        per_evaluator_grades: (definition) => {
            const blocked = gradeGuard(definition.id, definition.label);
            if (blocked) return blocked;
            const parts: ReportPart[] = [];
            for (const form of forms) {
                const entries = form.consolidated?.entries ?? [];
                if (forms.length > 1 || form.round > 1) parts.push({ type: "heading", text: `${formLabel(form)} — rodada ${form.round}` });
                const rows: ReportRow[] = entries
                    .map((entry) => ({
                        evaluator: input.labelEvaluator(entry.evaluatorId),
                        grade: entry.grade,
                        percent: entry.percentage,
                        weight: form.consolidated?.effectiveMethod === "weightedMean" ? entry.weight : null,
                        status: entry.discarded ? "Descartada" : entry.outlier ? "Destoante (outlier)" : "Válida",
                        // A hora do envio identificaria quem avaliou num evento anônimo — só sai quando os nomes saem.
                        submittedAt: input.anonymous ? null : entry.submittedAt,
                    }))
                    .sort((a, b) => String(a.evaluator).localeCompare(String(b.evaluator), "pt-BR", { sensitivity: "base", numeric: true }));
                const consolidatedForm = form.consolidated;
                parts.push({
                    type: "table",
                    totalRows: consolidatedForm && consolidatedForm.finalGrade !== null ? [rows.length] : [],
                    columns: [
                        { key: "evaluator", label: "Avaliador", weight: 2.5 },
                        { key: "grade", label: `Nota (de ${form.maxScore})`, kind: "score", align: "right" },
                        { key: "percent", label: "Percentual", kind: "percent", align: "right" },
                        ...(form.consolidated?.effectiveMethod === "weightedMean" ? [{ key: "weight", label: "Peso", kind: "score" as const, align: "right" as const }] : []),
                        { key: "status", label: "Situação", weight: 1.5 },
                        ...(input.anonymous ? [] : [{ key: "submittedAt", label: "Enviada em", kind: "date" as const, weight: 1.5 }]),
                    ],
                    rows:
                        consolidatedForm && consolidatedForm.finalGrade !== null
                            ? [
                                  ...rows,
                                  {
                                      evaluator: `Média das avaliações válidas (${consolidatedForm.evaluationsConsidered})`,
                                      grade: consolidatedForm.finalGrade,
                                      percent: consolidatedForm.finalPercentage,
                                  },
                              ]
                            : rows,
                });
            }
            parts.push(infoNote(`Descartadas não entram na média, no desvio nem no ranking.${input.anonymous ? " Avaliadores anônimos: os nomes não são divulgados." : ""}`));
            return { id: definition.id, title: definition.label, parts };
        },

        evaluations_detail: (definition) => {
            const blocked = gradeGuard(definition.id, definition.label);
            if (blocked) return blocked;
            const sections: ReportSection[] = [];
            for (const form of forms) {
                // Descartada não conta para a nota — e o detalhamento dela também não vai para o relatório.
                const entries = (form.consolidated?.entries ?? [])
                    .filter((entry) => !entry.discarded)
                    .map((entry) => ({ entry, label: input.labelEvaluator(entry.evaluatorId) }))
                    .sort((a, b) => String(a.label).localeCompare(String(b.label), "pt-BR", { sensitivity: "base", numeric: true }));
                for (const { entry, label } of entries) {
                    const number = sections.length + 1;
                    const detail = buildEvaluationDetailParts({
                        sections: form.formSections,
                        answers: input.answersByEvaluation.get(entry.evaluationId) ?? [],
                        gradeMode: form.gradeMode,
                        maxScore: form.maxScore,
                        finalGrade: entry.grade,
                        finalPercentage: entry.percentage,
                    });
                    sections.push({
                        id: definition.id,
                        title: `Avaliação ${number} — ${label}`,
                        sheetName: `Aval. ${number} - ${label}`,
                        parts: [
                            {
                                type: "keyValue",
                                entries: [
                                    kv("Avaliador", label),
                                    kv("Formulário", formLabel(form)),
                                    kv("Rodada", form.round, "integer"),
                                    kv("Situação", entry.outlier ? "Válida (nota destoante — outlier)" : "Válida"),
                                    kv(`Nota (escala 0–${form.maxScore})`, entry.grade, "score"),
                                    kv("Percentual", entry.percentage, "percent"),
                                    // A hora do envio identificaria quem avaliou num evento anônimo.
                                    ...(input.anonymous ? [] : [kv("Enviada em", entry.submittedAt, "date" as const)]),
                                ],
                            },
                            { type: "heading", text: "Respostas e notas por questão" },
                            ...(detail.length > 0 ? detail : [mutedNote("O formulário não tem questões.")]),
                        ],
                    });
                }
            }
            if (sections.length === 0) return noDataSection(definition.id, definition.label, "o projeto não tem avaliações válidas para detalhar.");
            return sections;
        },

        section_breakdown: (definition) => {
            const blocked = gradeGuard(definition.id, definition.label);
            if (blocked) return blocked;
            const parts: ReportPart[] = [];
            for (const form of forms) {
                if (form.sections === null) {
                    parts.push(infoNote(`"${formLabel(form)}": a nota foi informada manualmente, sem detalhamento por critério.`));
                    continue;
                }
                if (form.sections.length === 0) continue;
                parts.push({ type: "heading", text: `Critérios — ${formLabel(form)}` });
                parts.push({
                    type: "table",
                    columns: [
                        { key: "section", label: "Seção / critério", weight: 3 },
                        { key: "earned", label: "Pontos médios", kind: "score", align: "right" },
                        { key: "max", label: "Máximo", kind: "score", align: "right" },
                        { key: "percent", label: "Aproveitamento", kind: "percent", align: "right" },
                    ],
                    rows: form.sections.map((section) => ({
                        section: section.title,
                        earned: section.earnedAverage,
                        max: section.maxPoints,
                        percent: section.percentAverage,
                    })),
                });
            }
            if (parts.length === 0) return noDataSection(definition.id, definition.label, "os formulários deste projeto não têm critérios com nota.");
            return { id: definition.id, title: definition.label, parts };
        },

        std_deviation: (definition) => {
            const blocked = gradeGuard(definition.id, definition.label);
            if (blocked) return blocked;
            const rows = forms.map((form) => {
                const valid = (form.consolidated?.entries ?? []).filter((entry) => !entry.discarded).map((entry) => entry.grade);
                return { form: formLabel(form), valid: valid.length, average: mean(valid), stdDev: populationStdDev(valid), max: form.maxScore };
            });
            return {
                id: definition.id,
                title: definition.label,
                parts: [
                    {
                        type: "table",
                        columns: [
                            { key: "form", label: "Formulário", weight: 3 },
                            { key: "valid", label: "Avaliações válidas", kind: "integer", align: "right" },
                            { key: "average", label: "Média", kind: "score", align: "right" },
                            { key: "stdDev", label: "Desvio padrão", kind: "score", align: "right" },
                            { key: "max", label: "Escala", kind: "score", align: "right" },
                        ],
                        rows,
                    },
                    infoNote("Desvio padrão entre os avaliadores, em pontos da escala do formulário. Precisa de ao menos 2 avaliações válidas; quanto maior, mais divergentes as notas."),
                ],
            };
        },

        outliers: (definition) => {
            const blocked = gradeGuard(definition.id, definition.label);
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

        evaluator_feedback: (definition) => {
            const parts: ReportPart[] = [];
            for (const form of forms) {
                // Descartada não conta para a nota — e o comentário dela também não vai para o relatório.
                const comments = (form.consolidated?.entries ?? [])
                    .filter((entry) => !entry.discarded && entry.generalFeedback)
                    .map((entry) => `${input.labelEvaluator(entry.evaluatorId)}: ${entry.generalFeedback}`);
                if (comments.length === 0) continue;
                if (forms.length > 1) parts.push({ type: "heading", text: formLabel(form) });
                parts.push({ type: "paragraphs", items: comments });
            }
            if (parts.length === 0) return noDataSection(definition.id, definition.label, "nenhum avaliador deixou comentário.");
            return { id: definition.id, title: definition.label, parts };
        },

        event_average_comparison: (definition) => {
            if (result.finalPercentage === null) {
                return noDataSection(definition.id, definition.label, "o projeto ainda não tem nota para comparar.");
            }
            const project = result.finalPercentage;
            const row = (reference: string, average: number | null, graded: number): ReportRow => ({
                reference,
                graded,
                average,
                project,
                difference: average === null ? null : roundTo(project - average, 1),
            });
            return {
                id: definition.id,
                title: definition.label,
                parts: [
                    {
                        type: "table",
                        columns: [
                            { key: "reference", label: "Comparado com", weight: 3 },
                            { key: "graded", label: "Projetos com nota", kind: "integer", align: "right" },
                            { key: "average", label: "Média", kind: "percent", align: "right" },
                            { key: "project", label: "Este projeto", kind: "percent", align: "right" },
                            { key: "difference", label: "Diferença (p.p.)", kind: "percent", align: "right" },
                        ],
                        rows: [
                            row("Todo o evento", input.eventComparison.eventAveragePercent, input.eventComparison.eventGradedProjects),
                            ...input.eventComparison.disciplines.map((discipline) => row(`Disciplina: ${discipline.name}`, discipline.averagePercent, discipline.gradedProjects)),
                        ],
                    },
                    infoNote("Médias sobre os percentuais finais dos projetos com nota (a média inclui este projeto)."),
                ],
            };
        },

        attention_flag: (definition) => {
            const blocked = gradeGuard(definition.id, definition.label);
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

        score_chart: (definition) => {
            const blocked = gradeGuard(definition.id, definition.label);
            if (blocked) return blocked;
            const withSections = forms.filter((form) => form.sections && form.sections.length > 0);
            const items =
                withSections.length > 0
                    ? withSections.flatMap((form) =>
                          (form.sections ?? []).map((section) => ({
                              label: forms.length > 1 ? `${formLabel(form)} — ${section.title}` : section.title,
                              value: section.percentAverage,
                              max: 100,
                          })),
                      )
                    : forms.map((form) => ({ label: formLabel(form), value: form.percentage, max: 100 }));
            if (items.length === 0) return noDataSection(definition.id, definition.label, "não há critérios com nota para mostrar.");
            return {
                id: definition.id,
                title: definition.label,
                parts: [{ type: "barChart", title: withSections.length > 0 ? "Aproveitamento por critério" : "Percentual por formulário", items, valueKind: "percent" }],
            };
        },
    };

    const [head, ...optional] = assembleSections("project", requested, summary, builders);
    return [head, ...(consolidation ? [consolidation] : []), ...optional];
};
