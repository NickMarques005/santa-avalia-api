import { describe, expect, it } from "vitest";
import type { ConsolidatedEntryDto, ConsolidatedResultDto, ProjectResultDto } from "@domains/evaluations/dtos/consolidation.dto";
import type { IFormSection } from "@app-types/models/form.model.types";
import { makeEvaluatorLabeler } from "../helpers/reportStats.helper";
import { buildProjectReportSections, ProjectReportInput } from "./projectReport.builder";
import { buildEvaluationReportSections, EvaluationReportInput } from "./evaluationReport.builder";
import { averageSectionScores } from "./sectionAverages.helper";
import { formatAnswer, questionTypeLabel } from "./answerFormat.helper";
import type { ReportPart, ReportSection } from "../documents/reportDocument.types";

const entry = (evaluatorId: string, grade: number, extra: Partial<ConsolidatedEntryDto> = {}): ConsolidatedEntryDto => ({
    evaluationId: `ev-${evaluatorId}`,
    evaluatorId,
    evaluatorName: null,
    grade,
    percentage: grade * 10,
    deviation: 0,
    weight: 1,
    outlier: false,
    discarded: false,
    discardReason: null,
    discardedAt: null,
    generalFeedback: null,
    submittedAt: "2026-10-01T15:00:00.000Z",
    ...extra,
});

const consolidated = (entries: ConsolidatedEntryDto[], extra: Partial<ConsolidatedResultDto> = {}): ConsolidatedResultDto => ({
    contextType: "event",
    formAssignmentId: "fa1",
    formId: "f1",
    formTitle: "Banca",
    projectId: "p1",
    round: 1,
    effectiveRound: 1,
    countsForProject: true,
    rounds: [{ round: 1, completed: entries.length, valid: entries.length }],
    gradeMode: "calculated",
    maxScore: 10,
    finalGrade: 8,
    finalPercentage: 80,
    method: "simpleMean",
    effectiveMethod: "simpleMean",
    weightsFallback: false,
    evaluationsConsidered: entries.length,
    evaluationsDiscarded: 0,
    outlierThresholdPoints: 2,
    outliers: entries.filter((candidate) => candidate.outlier),
    entries,
    ungradedEntries: [],
    computedAt: "2026-10-01T15:00:00.000Z",
    ...extra,
});

const result = (extra: Partial<ProjectResultDto> = {}): ProjectResultDto => ({
    projectId: "p1",
    projectName: "Alfa",
    status: "final",
    method: "simpleMean",
    finalPercentage: 80,
    displayScore: 8,
    displayMaxScore: 10,
    evaluationsCount: 3,
    rank: 1,
    tied: false,
    rankedCount: 5,
    perFormScores: [],
    computedAt: null,
    revised: false,
    revision: 0,
    revisedAt: null,
    closingDisplayScore: null,
    ...extra,
});

const projectInput = (overrides: Partial<ProjectReportInput> = {}, entries: ConsolidatedEntryDto[] = [entry("e1", 9), entry("e2", 7), entry("e3", 8)]): ProjectReportInput => {
    const ids = entries.map((candidate) => candidate.evaluatorId);
    return {
        eventName: "Feira 2026",
        project: { name: "Alfa", memberNames: ["Ana", "Bia"], disciplineNames: ["Biologia"] },
        anonymous: false,
        labelEvaluator: makeEvaluatorLabeler(ids, false, new Map([["e1", "Carla"], ["e2", "Davi"], ["e3", "Eva"]])),
        result: result(),
        forms: [
            {
                formId: "f1",
                formTitle: "Banca",
                round: 1,
                maxScore: 10,
                gradeMode: "calculated",
                relativeWeight: 100,
                score: 8,
                percentage: 80,
                evaluationsCount: 3,
                discardedCount: 0,
                consolidated: consolidated(entries),
                sections: [{ sectionId: "s1", title: "Método", earnedAverage: 4, maxPoints: 5, percentAverage: 80 }],
                formSections: [],
            },
        ],
        answersByEvaluation: new Map(),
        completedEvaluations: 3,
        outlierThresholdPoints: 2,
        references: new Map([["f1", { title: "Banca", reference: 9 }]]),
        eventComparison: { eventAveragePercent: 70, eventGradedProjects: 5, disciplines: [{ name: "Biologia", averagePercent: 75, gradedProjects: 2 }] },
        ...overrides,
    };
};

const byId = (sections: ReportSection[], id: string) => sections.find((section) => section.id === id);
const tables = (section: ReportSection | undefined) => (section?.parts ?? []).filter((part) => part.type === "table") as Extract<ReportPart, { type: "table" }>[];
const noteText = (section: ReportSection | undefined) => (section?.parts.find((part) => part.type === "note") as { text: string } | undefined)?.text ?? "";
const everything = (sections: ReportSection[]) => JSON.stringify(sections);

describe("buildProjectReportSections", () => {
    it("respeita os blocos pedidos e a ordem do catálogo", () => {
        const sections = buildProjectReportSections(projectInput(), ["attention_flag", "per_evaluator_grades"]);
        expect(sections.map((section) => section.id)).toEqual(["summary", "consolidation", "per_evaluator_grades", "attention_flag"]);
    });

    it("notas por avaliador: situação Válida/Descartada/Destoante e SEM o motivo do descarte", () => {
        const sections = buildProjectReportSections(
            projectInput({}, [
                entry("e1", 9),
                entry("e2", 3, { outlier: true }),
                entry("e3", 1, { discarded: true, discardReason: "Avaliou o projeto errado", generalFeedback: "comentário do descartado" }),
            ]),
            ["per_evaluator_grades", "evaluator_feedback"],
        );
        const table = tables(byId(sections, "per_evaluator_grades"))[0];
        expect(table.rows.slice(0, 3).map((row) => [row.evaluator, row.status])).toEqual([
            ["Carla", "Válida"],
            ["Davi", "Destoante (outlier)"],
            ["Eva", "Descartada"],
        ]);
        // a última linha é a média das avaliações válidas, em destaque de total
        expect(table.rows[3]).toMatchObject({ evaluator: "Média das avaliações válidas (3)", grade: 8, percent: 80 });
        expect(table.totalRows).toEqual([3]);
        expect(everything(sections)).not.toContain("Avaliou o projeto errado");
        // comentário de avaliação descartada também não vai
        expect(everything(sections)).not.toContain("comentário do descartado");
    });

    it("anônimo: nenhum nome nem hora de envio vaza em nenhuma seção", () => {
        const entries = [entry("e1", 9, { generalFeedback: "Muito bom" }), entry("e2", 7, { outlier: true }), entry("e3", 8)];
        const sections = buildProjectReportSections(
            projectInput(
                {
                    anonymous: true,
                    labelEvaluator: makeEvaluatorLabeler(["e1", "e2", "e3"], true, new Map([["e1", "Carla"], ["e2", "Davi"], ["e3", "Eva"]])),
                },
                entries,
            ),
            ["per_evaluator_grades", "outliers", "evaluator_feedback"],
        );
        const text = everything(sections);
        expect(text).not.toMatch(/Carla|Davi|Eva\b/);
        expect(text).toContain("Avaliador 1");
        const grades = tables(byId(sections, "per_evaluator_grades"))[0];
        expect(grades.columns.map((column) => column.key)).not.toContain("submittedAt");
        expect(grades.rows.every((row) => !row.submittedAt)).toBe(true);
    });

    it("desvio padrão por formulário (populacional, pontos da escala); 1 avaliação = sem desvio", () => {
        const sections = buildProjectReportSections(projectInput({}, [entry("e1", 9), entry("e2", 7)]), ["std_deviation"]);
        expect(tables(byId(sections, "std_deviation"))[0].rows[0]).toMatchObject({ valid: 2, average: 8, stdDev: 1 });

        const single = buildProjectReportSections(projectInput({}, [entry("e1", 9)]), ["std_deviation"]);
        expect(tables(byId(single, "std_deviation"))[0].rows[0].stdDev).toBeNull();
    });

    it("descartada fica fora do desvio", () => {
        const sections = buildProjectReportSections(projectInput({}, [entry("e1", 9), entry("e2", 7), entry("e3", 0, { discarded: true })]), ["std_deviation"]);
        expect(tables(byId(sections, "std_deviation"))[0].rows[0]).toMatchObject({ valid: 2, average: 8, stdDev: 1 });
    });

    it("outliers: sem limite no evento = Não se aplica; com limite e ninguém destoando = aviso positivo", () => {
        const noThreshold = buildProjectReportSections(projectInput({ outlierThresholdPoints: null }), ["outliers"]);
        expect(noteText(byId(noThreshold, "outliers"))).toMatch(/^Não se aplica:/);

        const clean = buildProjectReportSections(projectInput(), ["outliers"]);
        expect(tables(byId(clean, "outliers"))).toHaveLength(0);
        expect(noteText(byId(clean, "outliers"))).toMatch(/Nenhuma avaliação destoou/);
    });

    it("sem formulário com nota: 'Não se aplica' se há avaliações enviadas, 'Sem dados' se não há", () => {
        const noGrade = buildProjectReportSections(projectInput({ forms: [], completedEvaluations: 2 }), ["std_deviation", "section_breakdown"]);
        expect(noteText(byId(noGrade, "std_deviation"))).toMatch(/^Não se aplica:/);
        expect(noteText(byId(noGrade, "section_breakdown"))).toMatch(/^Não se aplica:/);

        const none = buildProjectReportSections(projectInput({ forms: [], completedEvaluations: 0 }), ["std_deviation"]);
        expect(noteText(byId(none, "std_deviation"))).toMatch(/^Sem dados:/);
    });

    it("atenção: abaixo da referência; sem referência = Não se aplica", () => {
        const flagged = tables(byId(buildProjectReportSections(projectInput(), ["attention_flag"]), "attention_flag"))[0].rows;
        expect(flagged).toEqual([{ form: "Banca", score: 8, reference: 9, gap: 1 }]);

        const noRef = buildProjectReportSections(projectInput({ references: new Map([["f1", { title: "Banca", reference: null }]]) }), ["attention_flag"]);
        expect(noteText(byId(noRef, "attention_flag"))).toMatch(/^Não se aplica:/);
    });

    it("comparação com o evento e com a disciplina", () => {
        const rows = tables(byId(buildProjectReportSections(projectInput(), ["event_average_comparison"]), "event_average_comparison"))[0].rows;
        expect(rows).toEqual([
            { reference: "Todo o evento", graded: 5, average: 70, project: 80, difference: 10 },
            { reference: "Disciplina: Biologia", graded: 2, average: 75, project: 80, difference: 5 },
        ]);
    });

    it("gráfico de notas: barras por critério; sem critérios cai no percentual por formulário", () => {
        const withSections = byId(buildProjectReportSections(projectInput(), ["score_chart"]), "score_chart")?.parts[0] as Extract<ReportPart, { type: "barChart" }>;
        expect(withSections.items).toEqual([{ label: "Método", value: 80, max: 100 }]);

        const manual = projectInput();
        manual.forms[0].sections = null;
        const fallback = byId(buildProjectReportSections(manual, ["score_chart"]), "score_chart")?.parts[0] as Extract<ReportPart, { type: "barChart" }>;
        expect(fallback.items).toEqual([{ label: "Banca", value: 80, max: 100 }]);
    });

    it("resumo: posição com empate, revisão pós-encerramento e rótulos legíveis", () => {
        const [summary] = buildProjectReportSections(
            projectInput({ result: result({ rank: 1, tied: true, revised: true, revision: 1, closingDisplayScore: 7.5 }) }),
            [],
        );
        const entries = (summary.parts[0] as Extract<ReportPart, { type: "keyValue" }>).entries;
        expect(entries.find((candidate) => candidate.label === "Posição no evento")?.value).toBe("1º de 5 (empate)");
        expect(String(entries.find((candidate) => candidate.label === "Revisão após o encerramento")?.value)).toContain("7.5");
        expect(entries.find((candidate) => candidate.label === "Integrantes")?.value).toBe("Ana, Bia");
    });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const sections: IFormSection[] = [
    {
        id: "s1",
        title: "Método",
        order: 1,
        weight: { enabled: true, percentage: 100, maxPoints: 10 },
        content: [
            {
                id: "q1",
                order: 1,
                type: "question",
                questionType: "multiple_choice",
                question: "Qualidade",
                options: [
                    { id: "o1", label: "Ótima", weight: { enabled: true, points: 10 } },
                    { id: "o2", label: "Regular", weight: { enabled: true, points: 4 } },
                ],
                weight: { enabled: true, percentage: 100, maxPoints: 10, scoringType: "auto" },
                activeFeatures: [],
            },
        ],
    } as unknown as IFormSection,
];

const evaluationInput = (overrides: Partial<EvaluationReportInput> = {}): EvaluationReportInput => ({
    eventName: "Feira 2026",
    projectName: "Alfa",
    evaluatorLabel: "Carla",
    anonymous: false,
    formTitle: "Banca",
    round: 1,
    status: "completed",
    discarded: false,
    gradeMode: "calculated",
    gradeSource: "calculated",
    maxScore: 10,
    finalGrade: 10,
    finalPercentage: 100,
    submittedAt: "2026-10-01T15:00:00.000Z",
    generalFeedback: "Excelente trabalho",
    sections,
    answers: [{ questionId: "q1", sectionId: "s1", questionType: "multiple_choice", answer: "o1" }],
    groupComparison: { count: 2, averageGrade: 7, averagePercentage: 70 },
    ...overrides,
});

describe("buildProjectReportSections — respostas por avaliação", () => {
    const answersFor = (option: string) => [{ questionId: "q1", sectionId: "s1", questionType: "multiple_choice", answer: option }] as never;

    it("uma seção por avaliação válida (descartada fica de fora), com info geral e tabela por questão", () => {
        const entries = [entry("e1", 10), entry("e2", 4), entry("e3", 0, { discarded: true })];
        const input = projectInput({}, entries);
        input.forms[0].formSections = sections;
        input.answersByEvaluation = new Map([
            ["ev-e1", answersFor("o1")],
            ["ev-e2", answersFor("o2")],
        ]);
        const out = buildProjectReportSections(input, ["evaluations_detail"]).filter((section) => section.id === "evaluations_detail");

        expect(out.map((section) => section.title)).toEqual(["Avaliação 1 — Carla", "Avaliação 2 — Davi"]);
        expect(out[0].sheetName).toBe("Aval. 1 - Carla");
        const table = tables(out[1])[0];
        expect(table.rows[0]).toMatchObject({ section: "Método", question: "Qualidade", answer: "Regular", points: 4, max: 10 });
        expect(table.rows.at(-1)).toMatchObject({ question: "Nota final da avaliação (escala 0–10)", points: 4 });
        expect(JSON.stringify(out)).not.toContain("Eva");
    });

    it("anônimo: sem nome nem hora de envio", () => {
        const entries = [entry("e1", 10)];
        const input = projectInput({ anonymous: true, labelEvaluator: makeEvaluatorLabeler(["e1"], true, new Map([["e1", "Carla"]])) }, entries);
        input.forms[0].formSections = sections;
        input.answersByEvaluation = new Map([["ev-e1", answersFor("o1")]]);
        const out = buildProjectReportSections(input, ["evaluations_detail"]).filter((section) => section.id === "evaluations_detail");
        expect(JSON.stringify(out)).not.toMatch(/Carla|Enviada em/);
        expect(out[0].title).toBe("Avaliação 1 — Avaliador 1");
    });

    it("sem avaliação válida = Sem dados", () => {
        const input = projectInput({ forms: [], completedEvaluations: 0 });
        const out = buildProjectReportSections(input, ["evaluations_detail"]).filter((section) => section.id === "evaluations_detail");
        expect(out).toHaveLength(1);
        expect(noteText(out[0])).toMatch(/^Sem dados:/);
    });

    it("informações gerais trazem a consolidação com a nota final do projeto", () => {
        const [summary, consolidation] = buildProjectReportSections(projectInput(), []);
        expect(summary.title).toBe("Informações gerais");
        expect(consolidation.title).toBe("Consolidação das notas");
        const table = tables(consolidation)[0];
        expect(table.rows[0]).toMatchObject({ form: "Banca", score: 8, max: 10, percent: 80, weight: 100 });
        expect(table.rows[1]).toMatchObject({ form: "Nota final do projeto", score: 8, percent: 80 });
        expect(table.totalRows).toEqual([1]);
    });
});

describe("buildEvaluationReportSections", () => {
    it("respostas: rótulo da opção (não o id), pontos obtidos e máximo", () => {
        const table = tables(byId(buildEvaluationReportSections(evaluationInput(), ["answers_breakdown"]), "answers_breakdown"))[0];
        const rows = table.rows;
        expect(table.columns.map((column) => column.key)).toEqual(["section", "question", "type", "required", "answer", "points", "max", "notes"]);
        expect(table.highlightRows).toEqual([1]);
        expect(table.totalRows).toEqual([2, 3]);
        expect(rows[0]).toEqual({ section: "Método", question: "Qualidade", type: expect.any(String), required: "Não", answer: "Ótima", points: 10, max: 10, notes: null });
        // subtotal da seção e nota final fecham a tabela
        expect(rows[1]).toMatchObject({ section: "Método", question: "Subtotal da seção", points: 10, max: 10, notes: "100% de aproveitamento" });
        expect(rows[3]).toMatchObject({ question: "Nota final da avaliação (escala 0–10)", points: 10, max: 10, notes: "100%" });
    });

    it("nota manual: sem colunas de pontos e breakdown por seção 'Não se aplica'", () => {
        const sectionsOut = buildEvaluationReportSections(evaluationInput({ gradeMode: "manual", gradeSource: "manual" }), ["answers_breakdown", "section_breakdown"]);
        expect(tables(byId(sectionsOut, "answers_breakdown"))[0].columns.map((column) => column.key)).toEqual(["section", "question", "type", "required", "answer", "notes"]);
        expect(noteText(byId(sectionsOut, "section_breakdown"))).toMatch(/^Não se aplica:/);
    });

    it("breakdown por seção usa o mesmo cálculo do envio", () => {
        const rows = tables(byId(buildEvaluationReportSections(evaluationInput(), ["section_breakdown"]), "section_breakdown"))[0].rows;
        expect(rows).toEqual([{ section: "Método", points: 10, max: 10, percent: 100 }]);
    });

    it("comparação com a média só com ≥ 2 avaliações válidas", () => {
        const rows = tables(byId(buildEvaluationReportSections(evaluationInput(), ["form_average_comparison"]), "form_average_comparison"))[0].rows;
        expect(rows[2]).toMatchObject({ reference: "Diferença", grade: 3, percent: 30 });

        const alone = buildEvaluationReportSections(evaluationInput({ groupComparison: null }), ["form_average_comparison"]);
        expect(noteText(byId(alone, "form_average_comparison"))).toMatch(/^Não se aplica:/);
    });

    it("feedback do avaliador; ausente = Sem dados", () => {
        expect(byId(buildEvaluationReportSections(evaluationInput(), ["evaluator_feedback"]), "evaluator_feedback")?.parts[0]).toEqual({ type: "paragraphs", items: ["Excelente trabalho"] });
        expect(noteText(byId(buildEvaluationReportSections(evaluationInput({ generalFeedback: null }), ["evaluator_feedback"]), "evaluator_feedback"))).toMatch(/^Sem dados:/);
    });

    it("concluída com início tardio aparece como enviada com atraso no resumo", () => {
        const situation = (over: Partial<EvaluationReportInput>) => {
            const [summary] = buildEvaluationReportSections(evaluationInput(over), []);
            const entries = (summary.parts[0] as Extract<ReportPart, { type: "keyValue" }>).entries;
            return String(entries.find((candidate) => candidate.label === "Situação")?.value);
        };
        expect(situation({ startedLate: true })).toBe("Concluída (enviada com atraso)");
        expect(situation({ startedLate: false })).toBe("Concluída");
        expect(situation({ startedLate: true, status: "in_progress" })).toBe("Em andamento");
    });

    it("anônimo: sem hora de envio; descartada aparece como tal no resumo", () => {
        const [summary] = buildEvaluationReportSections(evaluationInput({ anonymous: true, evaluatorLabel: "Avaliador 1", discarded: true }), []);
        const entries = (summary.parts[0] as Extract<ReportPart, { type: "keyValue" }>).entries;
        expect(entries.map((candidate) => candidate.label)).not.toContain("Enviada em");
        expect(String(entries.find((candidate) => candidate.label === "Situação")?.value)).toMatch(/^Descartada/);
    });
});

describe("formatAnswer", () => {
    const question = { options: [{ id: "o1", label: "Ótima" }, { id: "o2", label: "Boa" }] } as never;

    it.each([
        [null, "(sem resposta)"],
        ["", "(sem resposta)"],
        [[], "(sem resposta)"],
        ["o2", "Boa"],
        [["o1", "o2"], "Ótima; Boa"],
        [true, "Sim"],
        [0, "0"],
        ["texto livre", "texto livre"],
        [{ Clareza: "Alta", Tema: ["A", "B"] }, "Clareza: Alta; Tema: A, B"],
    ])("%j → %s", (answer, expected) => {
        expect(formatAnswer(question, answer as never)).toBe(expected);
    });

    const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQ";

    it.each([
        [{ questionType: "signature" }, PNG, "Assinatura registrada"],
        [{ questionType: "signature" }, null, "(sem resposta)"],
        [{ questionType: "short_text" }, PNG, "Imagem anexada (não incluída no relatório)"],
        [{ questionType: "linear_scale", scale: { min: 1, max: 10 } }, 7, "7 de 10"],
        [{ questionType: "linear_scale", scale: { min: 0, max: 100 } }, 85, "85 de 100 (escala 0–100)"],
        [{ questionType: "rating", scale: { max: 5 } }, "4", "4 de 5"],
        [{ questionType: "linear_scale" }, 3, "3"],
        [{ questionType: "date" }, "2026-10-16", "16/10/2026"],
        [{ questionType: "date" }, "2026-10-16T14:30:00.000Z", "16/10/2026 14:30"],
        [{ questionType: "time" }, "14:30", "14:30"],
        [{ questionType: "file_upload" }, {}, "(sem resposta)"],
        [{ questionType: "file_upload" }, ["https://cdn.x/a/relatorio.pdf?v=1"], "relatorio.pdf"],
        [{ questionType: "file_upload" }, [PNG, PNG], "Arquivo(s) anexado(s) (2)"],
        [{ questionType: "checkboxes" }, ["a", PNG], "a; Imagem anexada (não incluída no relatório)"],
    ])("por tipo %j · %j → %s", (config, answer, expected) => {
        expect(formatAnswer(config as never, answer as never)).toBe(expected);
    });

    it("rótulo do tipo da questão", () => {
        expect(questionTypeLabel("linear_scale")).toBe("Escala linear");
        expect(questionTypeLabel("novo_tipo")).toBe("novo_tipo");
        expect(questionTypeLabel(undefined)).toBeNull();
    });
});

describe("averageSectionScores", () => {
    it("média do aproveitamento por seção entre as avaliações", () => {
        const answers = (optionId: string) => [{ questionId: "q1", sectionId: "s1", questionType: "multiple_choice", answer: optionId }];
        const result = averageSectionScores(sections, [answers("o1"), answers("o2")], 10);
        expect(result).toEqual([{ sectionId: "s1", title: "Método", earnedAverage: 7, maxPoints: 10, percentAverage: 70 }]);
    });

    it("sem avaliações = lista vazia", () => {
        expect(averageSectionScores(sections, [], 10)).toEqual([]);
    });
});
