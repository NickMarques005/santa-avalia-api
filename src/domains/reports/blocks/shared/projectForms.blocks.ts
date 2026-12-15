/**
 * Blocos do relatório de UM projeto, formulário a formulário (notas por avaliador, respostas, critérios, desvio,
 * feedback, comparação com a média, gráfico). Não sabem se a origem é evento ou apresentação: recebem `ProjectFormsView`.
 * Notas por avaliador ficam na escala do formulário, como na tela de avaliação.
 */
import type { IFormSection } from "@domains/forms/models/form.model.types";
import type { IEvaluationAnswer } from "@domains/evaluations/models/evaluation.model.types";
import { ReportBlockDefinition } from "@app-types/features/report/report.types";
import type { GradeMode } from "@domains/evaluations/utils/scoring/gradeMode.helper";
import { ReportPart, ReportRow, ReportSection, infoNote, mutedNote, noDataSection, notApplicableSection } from "../../documents/reportDocument.types";
import { mean, populationStdDev, roundTo } from "../../helpers/reportStats.helper";
import { kv } from "./reportBlocks.shared";
import { buildEvaluationDetailParts } from "./evaluationDetail.helper";
import type { SectionAverage } from "./sectionAverages.helper";

/** Uma avaliação concluída do projeto num formulário (válida ou descartada). */
export interface FormEvaluationEntry {
    evaluationId: string;
    evaluatorId: string;
    /** Na escala do formulário. */
    grade: number;
    percentage: number;
    /** Peso na média (1 na simples). */
    weight: number;
    /** Destoante (só o evento sinaliza). */
    outlier: boolean;
    discarded: boolean;
    generalFeedback: string | null;
    submittedAt: string | null;
}

export interface ProjectFormView {
    formId: string;
    formTitle: string | null;
    maxScore: number;
    gradeMode: GradeMode;
    entries: FormEvaluationEntry[];
    /** Média das avaliações válidas (linha de total da tabela por avaliador); `null` = sem nota. */
    average: { grade: number; percentage: number | null; considered: number } | null;
    /** A média usa o peso de cada avaliador: mostra a coluna "Peso". */
    weighted: boolean;
    /** Percentual do formulário no projeto — o gráfico usa quando não há critérios. */
    percentage: number | null;
    /** `null` = sem detalhamento por critério (nota informada manualmente). */
    sections: SectionAverage[] | null;
    /** Estrutura do formulário (seções e questões) — base da tabela de respostas de cada avaliação. */
    formSections: IFormSection[];
}

export interface ProjectFormsView {
    forms: ProjectFormView[];
    /** Esconde quem avaliou e a hora do envio. */
    anonymous: boolean;
    labelEvaluator: (evaluatorId: string) => string;
    /** Respostas de cada avaliação (por id) — só as que aparecem em `forms[].entries`. */
    answersByEvaluation: Map<string, IEvaluationAnswer[]>;
    /** Avaliações concluídas do projeto (com ou sem nota) — separa "sem avaliação" de "formulário sem nota". */
    completedEvaluations: number;
}

export const formLabel = (form: Pick<ProjectFormView, "formTitle">): string => form.formTitle?.trim() || "Formulário sem título";

const byLabel = (a: unknown, b: unknown) => String(a).localeCompare(String(b), "pt-BR", { sensitivity: "base", numeric: true });

/** Blocos que dependem de nota: sem formulário com nota não há o que calcular — e o motivo certo muda a mensagem. */
export const gradeGuard = (view: ProjectFormsView, definition: ReportBlockDefinition): ReportSection | null => {
    if (view.forms.length > 0) return null;
    return view.completedEvaluations > 0
        ? notApplicableSection(definition.id, definition.label, "os formulários deste projeto não produzem nota.")
        : noDataSection(definition.id, definition.label, "o projeto ainda não tem avaliações concluídas.");
};

export const perEvaluatorGradesBlock = (definition: ReportBlockDefinition, view: ProjectFormsView): ReportSection => {
    const blocked = gradeGuard(view, definition);
    if (blocked) return blocked;
    const { forms, anonymous } = view;
    const parts: ReportPart[] = [];
    for (const form of forms) {
        if (forms.length > 1) parts.push({ type: "heading", text: formLabel(form) });
        const rows: ReportRow[] = form.entries
            .map((entry) => ({
                evaluator: view.labelEvaluator(entry.evaluatorId),
                grade: entry.grade,
                percent: entry.percentage,
                weight: form.weighted ? entry.weight : null,
                status: entry.discarded ? "Descartada" : entry.outlier ? "Destoante (outlier)" : "Válida",
                // A hora do envio identificaria quem avaliou num evento anônimo — só sai quando os nomes saem.
                submittedAt: anonymous ? null : entry.submittedAt,
            }))
            .sort((a, b) => byLabel(a.evaluator, b.evaluator));
        parts.push({
            type: "table",
            totalRows: form.average ? [rows.length] : [],
            columns: [
                { key: "evaluator", label: "Avaliador", weight: 2.5 },
                { key: "grade", label: `Nota (de ${form.maxScore})`, kind: "score", align: "right" },
                { key: "percent", label: "Percentual", kind: "percent", align: "right" },
                ...(form.weighted ? [{ key: "weight", label: "Peso", kind: "score" as const, align: "right" as const }] : []),
                { key: "status", label: "Situação", weight: 1.5 },
                ...(anonymous ? [] : [{ key: "submittedAt", label: "Enviada em", kind: "date" as const, weight: 1.5 }]),
            ],
            rows: form.average
                ? [...rows, { evaluator: `Média das avaliações válidas (${form.average.considered})`, grade: form.average.grade, percent: form.average.percentage }]
                : rows,
        });
    }
    parts.push(infoNote(`Descartadas não entram na média, no desvio nem na premiação.${anonymous ? " Avaliadores anônimos: os nomes não são divulgados." : ""}`));
    return { id: definition.id, title: definition.label, parts };
};

/** Uma seção por avaliação válida, com as respostas e a nota de cada questão. */
export const evaluationsDetailBlock = (definition: ReportBlockDefinition, view: ProjectFormsView): ReportSection | ReportSection[] => {
    const blocked = gradeGuard(view, definition);
    if (blocked) return blocked;
    const sections: ReportSection[] = [];
    for (const form of view.forms) {
        // Descartada não conta para a nota — e o detalhamento dela também não vai para o relatório.
        const entries = form.entries
            .filter((entry) => !entry.discarded)
            .map((entry) => ({ entry, label: view.labelEvaluator(entry.evaluatorId) }))
            .sort((a, b) => byLabel(a.label, b.label));
        for (const { entry, label } of entries) {
            const number = sections.length + 1;
            const detail = buildEvaluationDetailParts({
                sections: form.formSections,
                answers: view.answersByEvaluation.get(entry.evaluationId) ?? [],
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
                            kv("Situação", entry.outlier ? "Válida (nota destoante — outlier)" : "Válida"),
                            kv(`Nota (escala 0–${form.maxScore})`, entry.grade, "score"),
                            kv("Percentual", entry.percentage, "percent"),
                            // A hora do envio identificaria quem avaliou num evento anônimo.
                            ...(view.anonymous ? [] : [kv("Enviada em", entry.submittedAt, "date" as const)]),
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
};

export const sectionBreakdownBlock = (definition: ReportBlockDefinition, view: ProjectFormsView): ReportSection => {
    const blocked = gradeGuard(view, definition);
    if (blocked) return blocked;
    const parts: ReportPart[] = [];
    for (const form of view.forms) {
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
            rows: form.sections.map((section) => ({ section: section.title, earned: section.earnedAverage, max: section.maxPoints, percent: section.percentAverage })),
        });
    }
    if (parts.length === 0) return noDataSection(definition.id, definition.label, "os formulários deste projeto não têm critérios com nota.");
    return { id: definition.id, title: definition.label, parts };
};

export const stdDeviationBlock = (definition: ReportBlockDefinition, view: ProjectFormsView): ReportSection => {
    const blocked = gradeGuard(view, definition);
    if (blocked) return blocked;
    const rows = view.forms.map((form) => {
        const valid = form.entries.filter((entry) => !entry.discarded).map((entry) => entry.grade);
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
};

export const evaluatorFeedbackBlock = (definition: ReportBlockDefinition, view: ProjectFormsView): ReportSection => {
    const parts: ReportPart[] = [];
    for (const form of view.forms) {
        // Descartada não conta para a nota — e o comentário dela também não vai para o relatório.
        const comments = form.entries
            .filter((entry) => !entry.discarded && entry.generalFeedback)
            .map((entry) => `${view.labelEvaluator(entry.evaluatorId)}: ${entry.generalFeedback}`);
        if (comments.length === 0) continue;
        if (view.forms.length > 1) parts.push({ type: "heading", text: formLabel(form) });
        parts.push({ type: "paragraphs", items: comments });
    }
    if (parts.length === 0) return noDataSection(definition.id, definition.label, "nenhum avaliador deixou comentário.");
    return { id: definition.id, title: definition.label, parts };
};

export interface AverageReference {
    /** "Todo o evento", "Disciplina: Física"… */
    reference: string;
    averagePercent: number | null;
    gradedProjects: number;
}

/** Percentual final do projeto × média da origem (e de cada disciplina dele). */
export const averageComparisonBlock = (definition: ReportBlockDefinition, projectPercent: number | null, references: AverageReference[]): ReportSection => {
    if (projectPercent === null) return noDataSection(definition.id, definition.label, "o projeto ainda não tem nota para comparar.");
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
                rows: references.map((row) => ({
                    reference: row.reference,
                    graded: row.gradedProjects,
                    average: row.averagePercent,
                    project: projectPercent,
                    difference: row.averagePercent === null ? null : roundTo(projectPercent - row.averagePercent, 1),
                })),
            },
            infoNote("Médias sobre os percentuais finais dos projetos com nota (a média inclui este projeto)."),
        ],
    };
};

export const scoreChartBlock = (definition: ReportBlockDefinition, view: ProjectFormsView): ReportSection => {
    const blocked = gradeGuard(view, definition);
    if (blocked) return blocked;
    const { forms } = view;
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
            : forms.filter((form) => form.percentage !== null).map((form) => ({ label: formLabel(form), value: form.percentage as number, max: 100 }));
    if (items.length === 0) return noDataSection(definition.id, definition.label, "não há critérios com nota para mostrar.");
    return {
        id: definition.id,
        title: definition.label,
        parts: [{ type: "barChart", title: withSections.length > 0 ? "Aproveitamento por critério" : "Percentual por formulário", items, valueKind: "percent" }],
    };
};
