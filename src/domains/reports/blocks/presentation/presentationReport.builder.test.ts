import { describe, expect, it } from "vitest";
import { computePresentationResults } from "@domains/presentations/helpers/presentationResults.helper";
import type { ReportPart, ReportSection } from "../../documents/reportDocument.types";
import { PresentationReportInput, buildPresentationReportSections } from "./presentationReport.builder";
import { buildPresentationProjectReportSections, PresentationProjectReportInput } from "./presentationProjectReport.builder";
import { PresentationProjectResult, PresentationScale, formGradeRows, toRankingRows } from "./presentationBlocks.shared";

const scale: PresentationScale = { maxGrade: 10, passingGrade: 6, weights: null };

/** Resultado oficial calculado pela MESMA função da aba Resultados. */
const official = (weights: Map<string, number> | null = null): PresentationProjectResult[] =>
    computePresentationResults(
        [
            { id: "p1", name: "Alfa", formIds: ["f1", "f2"] },
            { id: "p2", name: "Beta", formIds: ["f1"] },
            { id: "p3", name: "Gama", formIds: ["f1"] },
            { id: "p4", name: "Delta", formIds: ["f1"] },
        ],
        [
            { projectId: "p1", formId: "f1", status: "completed", finalPercentage: 90 },
            { projectId: "p1", formId: "f2", status: "completed", finalPercentage: 70 },
            { projectId: "p2", formId: "f1", status: "completed", finalPercentage: 80 },
            { projectId: "p3", formId: "f1", status: "completed", finalPercentage: 50 },
            { projectId: "p4", formId: "f1", status: "available", finalPercentage: null },
        ],
        weights,
        10,
    ).map((project) => ({
        ...project,
        forms: project.forms.map((form) => ({ ...form, title: form.formId === "f1" ? "Banca" : "Pôster" })),
        disciplineIds: project.projectId === "p3" ? ["d2"] : ["d1"],
    }));

const generalInput = (over: Partial<PresentationReportInput> = {}): PresentationReportInput => ({
    presentationName: "Mostra",
    finishedAt: "2026-11-10T12:00:00.000Z",
    scale,
    projects: official(),
    disciplines: [
        { id: "d1", name: "Física" },
        { id: "d2", name: "Química" },
    ],
    filterDiscipline: null,
    groupBy: null,
    evaluationRecords: [],
    evaluationRows: [
        { projectId: "p1", evaluatorId: "u1", status: "completed", count: 2, open: false },
        { projectId: "p2", evaluatorId: "u2", status: "completed", count: 1, open: true },
    ],
    evaluatorNames: new Map([
        ["u1", "Ana"],
        ["u2", "Bia"],
    ]),
    topN: 2,
    ...over,
});

const section = (sections: ReportSection[], id: string) => sections.find((candidate) => candidate.id === id);
const noteText = (target: ReportSection | undefined) => target?.parts.map((part) => (part.type === "note" ? part.text : "")).join(" ");
const table = (target: ReportSection | undefined) => target?.parts.find((part): part is Extract<ReportPart, { type: "table" }> => part.type === "table");

describe("relatório geral da apresentação", () => {
    it("ranking = posição e nota OFICIAIS (paridade com Resultados), só quem tem nota, com a situação pelo corte", () => {
        const sections = buildPresentationReportSections(generalInput(), undefined);
        const ranking = table(section(sections, "project_ranking"));
        expect(ranking?.rows.map((row) => [row.rank, row.project, row.score, row.situation])).toEqual([
            [1, "Alfa", 8, "Aprovado"],
            [1, "Beta", 8, "Aprovado"],
            [3, "Gama", 5, "Reprovado"],
        ]);
        expect(ranking?.columns.map((column) => column.label)).toContain("Situação (corte 6)");
    });

    it("sem nota de corte: sem coluna de situação e a seção de atenção não se aplica", () => {
        const sections = buildPresentationReportSections(generalInput({ scale: { ...scale, passingGrade: null } }), undefined);
        expect(table(section(sections, "project_ranking"))?.columns.some((column) => column.key === "situation")).toBe(false);
        expect(noteText(section(sections, "attention_flag"))).toMatch(/nota de corte/);
    });

    it("atenção lista quem ficou abaixo do corte, com quanto falta", () => {
        const rows = table(section(buildPresentationReportSections(generalInput(), undefined), "attention_flag"))?.rows;
        expect(rows).toEqual([{ rank: 3, project: "Gama", score: 5, gap: 1 }]);
    });

    it("blocos na ordem do catálogo e só os pedidos", () => {
        const ids = buildPresentationReportSections(generalInput(), ["criteria_comparison", "project_ranking"]).map((item) => item.id);
        expect(ids).toEqual(["summary", "project_ranking", "criteria_comparison"]);
    });

    it("participação separa as avaliações pegas em vínculo aberto", () => {
        const participation = table(section(buildPresentationReportSections(generalInput(), undefined), "evaluator_participation"));
        expect(participation?.columns.map((column) => column.key)).toContain("open");
        expect(participation?.rows.find((row) => row.evaluator === "Bia")?.open).toBe(1);
    });

    it("filtro de disciplina recalcula a posição dentro do escopo", () => {
        const rows = toRankingRows(official(), scale, "d2");
        expect(rows.map((row) => [row.name, row.rank])).toEqual([["Gama", 1]]);
    });

    it("top N usa a posição oficial: empate no corte entra junto", () => {
        const top = section(buildPresentationReportSections(generalInput({ topN: 1 }), undefined), "top_n_highlight");
        expect(table(top)?.rows.map((row) => row.project)).toEqual(["Alfa", "Beta"]);
    });
});

describe("notas por formulário (mesma conta da planilha rápida)", () => {
    it("os pontos de cada formulário somam a nota final do projeto — com e sem peso", () => {
        for (const weights of [null, new Map([["f1", 3], ["f2", 1]])]) {
            const alfa = official(weights).find((project) => project.projectId === "p1") as PresentationProjectResult;
            const points = formGradeRows(alfa, { ...scale, weights }, false).reduce((total, row) => total + (row.points as number), 0);
            expect(points).toBeCloseTo(alfa.grade as number, 2);
        }
    });
});

describe("relatório de projeto da apresentação", () => {
    const projectInput = (over: Partial<PresentationProjectReportInput> = {}): PresentationProjectReportInput => ({
        presentationName: "Mostra",
        scale,
        project: official().find((project) => project.projectId === "p3") as PresentationProjectResult,
        memberNames: ["Caio"],
        disciplineNames: ["Química"],
        rankedCount: 3,
        forms: { forms: [], anonymous: false, labelEvaluator: (id) => id, answersByEvaluation: new Map(), completedEvaluations: 1 },
        averages: [{ reference: "Toda a apresentação", averagePercent: 70, gradedProjects: 3 }],
        ...over,
    });

    it("resumo traz posição oficial e situação; Situação compara com o corte", () => {
        const sections = buildPresentationProjectReportSections(projectInput(), undefined);
        const summary = section(sections, "summary")?.parts[0];
        const entries = summary?.type === "keyValue" ? summary.entries : [];
        expect(entries.find((entry) => entry.label === "Posição na apresentação")?.value).toBe("3º de 3");
        expect(entries.find((entry) => entry.label === "Situação")?.value).toBe("Reprovado");

        const situation = section(sections, "attention_flag")?.parts[0];
        expect(situation?.type === "keyValue" && situation.entries.find((entry) => entry.label === "Diferença")?.value).toBe(-1);
    });

    it("comparação com a média usa o rótulo da apresentação", () => {
        const comparison = table(section(buildPresentationProjectReportSections(projectInput(), undefined), "presentation_average_comparison"));
        expect(comparison?.rows[0]).toMatchObject({ reference: "Toda a apresentação", average: 70, project: 50, difference: -20 });
    });

    it("blocos de nota sem formulário com nota: explica que ainda não há avaliação", () => {
        const sections = buildPresentationProjectReportSections(projectInput({ forms: { forms: [], anonymous: false, labelEvaluator: (id) => id, answersByEvaluation: new Map(), completedEvaluations: 0 } }), ["per_evaluator_grades"]);
        expect(noteText(section(sections, "per_evaluator_grades"))).toMatch(/ainda não tem avaliações/);
    });
});
