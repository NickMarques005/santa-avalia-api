import { describe, expect, it } from "vitest";
import type { EventResultItemDto } from "@domains/evaluations/dtos/consolidation.dto";
import { buildEventReportSections, EventReportInput } from "./eventReport.builder";
import { buildComparativeReportSections } from "./comparativeReport.builder";
import type { AwardDto } from "@domains/awards/services/award.service";
import { validPercentagesByProject } from "../shared/reportBlocks.shared";
import type { ReportPart, ReportSection } from "../../documents/reportDocument.types";

const item = (projectId: string, name: string, percent: number | null, extra: Partial<EventResultItemDto> = {}): EventResultItemDto => ({
    projectId,
    projectName: name,
    projectImage: null,
    finalPercentage: percent,
    displayScore: percent === null ? null : percent / 10,
    displayMaxScore: 10,
    evaluationsCount: percent === null ? 0 : 3,
    formsCount: percent === null ? 0 : 1,
    computedAt: null,
    revised: false,
    revision: 0,
    revisedAt: null,
    closingDisplayScore: null,
    ...extra,
});

const baseInput = (overrides: Partial<EventReportInput> = {}): EventReportInput => ({
    eventName: "Feira 2026",
    status: "final",
    method: "simpleMean",
    frozenAt: "2026-10-03T12:00:00.000Z",
    resultsPublishedAt: null,
    items: [item("p1", "Alfa", 90), item("p2", "Beta", 90), item("p3", "Gama", 70), item("p4", "Delta", null)],
    projects: [
        { id: "p1", name: "Alfa", disciplineIds: ["bio"] },
        { id: "p2", name: "Beta", disciplineIds: ["bio", "fis"] },
        { id: "p3", name: "Gama", disciplineIds: ["fis"] },
        { id: "p4", name: "Delta", disciplineIds: [] },
    ],
    disciplines: [
        { id: "bio", name: "Biologia" },
        { id: "fis", name: "Física" },
    ],
    filterDiscipline: null,
    groupBy: null,
    evaluationRows: [
        { projectId: "p1", evaluatorId: "e1", status: "completed", count: 1 },
        { projectId: "p2", evaluatorId: "e1", status: "completed", count: 1 },
        { projectId: "p3", evaluatorId: "e2", status: "completed", count: 1 },
        { projectId: "p4", evaluatorId: "e2", status: "available", count: 1 },
    ],
    evaluatorNames: new Map([
        ["e1", "Ana"],
        ["e2", "Beatriz"],
    ]),
    perFormScoresByProject: new Map([["p3", [{ formId: "f1", score: 5 }]]]),
    references: new Map([["f1", { title: "Banca", reference: 6 }]]),
    projectsWithCompletedEvaluation: new Set(["p1", "p2", "p3"]),
    awards: [],
    ...overrides,
});

const award = (name: string, winners: { projectId: string; name: string; score: number | null; source?: "rule" | "manual" }[]): AwardDto => ({
    id: name,
    name,
    description: null,
    icon: "trophy",
    order: 0,
    rule: { type: "manual", minPercentage: null, disciplineIds: [] },
    includedProjectIds: [],
    excludedProjectIds: [],
    ruleMatchCount: 0,
    winners: winners.map((winner) => ({ slug: null, image: null, source: "manual", ...winner })),
});

const byId = (sections: ReportSection[], id: string) => sections.find((section) => section.id === id);
const parts = (section: ReportSection | undefined): ReportPart[] => section?.parts ?? [];
const tables = (section: ReportSection | undefined) => parts(section).filter((part) => part.type === "table") as Extract<ReportPart, { type: "table" }>[];
const noteText = (section: ReportSection | undefined) => (parts(section).find((part) => part.type === "note") as { text: string } | undefined)?.text ?? "";

describe("buildEventReportSections", () => {
    it("só entram os blocos pedidos, na ordem do catálogo; [] = só o resumo", () => {
        const some = buildEventReportSections(baseInput(), ["unevaluated_projects", "project_grades"]);
        expect(some.map((section) => section.id)).toEqual(["summary", "project_grades", "unevaluated_projects"]);

        expect(buildEventReportSections(baseInput(), []).map((section) => section.id)).toEqual(["summary"]);
        expect(buildEventReportSections(baseInput(), undefined).map((section) => section.id)).toEqual([
            "summary",
            "project_grades",
            "awards",
            "evaluations_list",
            "score_distribution_chart",
            "evaluator_participation",
            "evaluation_time",
            "unevaluated_projects",
            "discipline_breakdown",
            "attention_flag",
        ]);
    });

    it("notas dos projetos: ordem alfabética, sem coluna de posição; sem nota sinalizado", () => {
        const [, grades] = buildEventReportSections(baseInput(), ["project_grades"]);
        const [table] = tables(grades);
        expect(table.columns.map((column) => column.key)).not.toContain("rank");
        expect(table.rows.map((row) => [row.project, row.score, row.note])).toEqual([
            ["Alfa", 9, null],
            ["Beta", 9, null],
            ["Delta", null, "Sem nota"],
            ["Gama", 7, null],
        ]);
    });

    it("premiações: um bloco por prêmio com os vencedores; sem prêmio = Sem dados", () => {
        const sections = buildEventReportSections(
            baseInput({ awards: [award("Destaque", [{ projectId: "p1", name: "Alfa", score: 9, source: "rule" }]), award("Menção", [])] }),
            ["awards"],
        );
        const text = JSON.stringify(byId(sections, "awards"));
        expect(text).toContain("Destaque");
        expect(text).toContain("Alfa");
        expect(noteText(byId(buildEventReportSections(baseInput(), ["awards"]), "awards"))).toMatch(/não tem premiações/);
    });

    it("filtro de disciplina recorta o escopo e o resumo conta só o escopo", () => {
        const sections = buildEventReportSections(baseInput({ filterDiscipline: { id: "fis", name: "Física" } }), ["project_grades"]);
        const rows = tables(byId(sections, "project_grades"))[0].rows;
        expect(rows.map((row) => row.project)).toEqual(["Beta", "Gama"]);
        const summary = parts(byId(sections, "summary"))[0] as Extract<ReportPart, { type: "keyValue" }>;
        expect(summary.entries.find((entry) => entry.label === "Projetos")?.value).toBe(2);
        expect(summary.entries.find((entry) => entry.label === "Disciplina")?.value).toBe("Física");
    });

    it("resumo mostra 'Concluídas com atraso' só quando existe alguma", () => {
        const labelsOf = (input: EventReportInput) =>
            (buildEventReportSections(input, [])[0].parts[0] as Extract<ReportPart, { type: "keyValue" }>).entries;
        expect(labelsOf(baseInput()).map((entry) => entry.label)).not.toContain("Concluídas com atraso");

        const late = baseInput({
            evaluationRows: [
                { projectId: "p1", evaluatorId: "e1", status: "completed", count: 2, lateCount: 1 },
                { projectId: "p2", evaluatorId: "e1", status: "completed", count: 1, lateCount: 1 },
                { projectId: "p4", evaluatorId: "e2", status: "available", count: 1, lateCount: 0 },
            ],
        });
        expect(labelsOf(late).find((entry) => entry.label === "Concluídas com atraso")?.value).toBe(2);
    });

    it("groupBy=discipline: uma tabela por disciplina; projeto em 2 disciplinas aparece nas duas", () => {
        const sections = buildEventReportSections(baseInput({ groupBy: "discipline" }), ["project_grades"]);
        const grades = byId(sections, "project_grades");
        const headings = parts(grades).filter((part) => part.type === "heading").map((part) => (part as { text: string }).text);
        expect(headings).toEqual(["Biologia", "Física", "Sem disciplina"]);
        const [bio, fis] = tables(grades);
        expect(bio.rows.map((row) => row.project)).toEqual(["Alfa", "Beta"]);
        expect(fis.rows.map((row) => row.project)).toEqual(["Beta", "Gama"]);
    });

    it("histograma normalizado 0–10 com os projetos COM nota", () => {
        const chart = parts(byId(buildEventReportSections(baseInput(), ["score_distribution_chart"]), "score_distribution_chart"))[0];
        expect(chart.type).toBe("columnChart");
        const bins = (chart as Extract<ReportPart, { type: "columnChart" }>).bins;
        expect(bins).toHaveLength(10);
        expect(bins[9].value).toBe(2); // 90% → faixa 9–10
        expect(bins[7].value).toBe(1); // 70% → faixa 7–8
        expect(bins.reduce((sum, bin) => sum + bin.value, 0)).toBe(3);
    });

    it("sem nenhuma nota: o gráfico vira 'Sem dados', nunca um gráfico vazio", () => {
        const sections = buildEventReportSections(baseInput({ items: [item("p1", "Alfa", null)] }), ["score_distribution_chart"]);
        expect(noteText(byId(sections, "score_distribution_chart"))).toMatch(/^Sem dados:/);
    });

    it("participação mantém os NOMES mesmo em evento anônimo (acompanhamento, não revela nota)", () => {
        const sections = buildEventReportSections(baseInput(), ["evaluator_participation"]);
        const rows = tables(byId(sections, "evaluator_participation"))[0].rows;
        expect(rows.find((row) => row.evaluator === "Beatriz")).toMatchObject({ assigned: 2, completed: 1, pending: 1, completion: 50 });
        // quem tem pendência vem primeiro
        expect(rows[0].evaluator).toBe("Beatriz");
    });

    it("projetos sem avaliação concluída", () => {
        const rows = tables(byId(buildEventReportSections(baseInput(), ["unevaluated_projects"]), "unevaluated_projects"))[0].rows;
        expect(rows.map((row) => row.project)).toEqual(["Delta"]);

        const all = buildEventReportSections(baseInput({ projectsWithCompletedEvaluation: new Set(["p1", "p2", "p3", "p4"]) }), ["unevaluated_projects"]);
        expect(tables(byId(all, "unevaluated_projects"))).toHaveLength(0);
    });

    it("disciplina: 'Não se aplica' com 1 disciplina, com filtro, e tabela com ≥ 2", () => {
        const one = buildEventReportSections(baseInput({ disciplines: [{ id: "bio", name: "Biologia" }] }), ["discipline_breakdown"]);
        expect(noteText(byId(one, "discipline_breakdown"))).toMatch(/^Não se aplica:.*única disciplina/);

        const filtered = buildEventReportSections(baseInput({ filterDiscipline: { id: "bio", name: "Biologia" } }), ["discipline_breakdown"]);
        expect(noteText(byId(filtered, "discipline_breakdown"))).toMatch(/^Não se aplica:/);

        const rows = tables(byId(buildEventReportSections(baseInput(), ["discipline_breakdown"]), "discipline_breakdown"))[0].rows;
        expect(rows.find((row) => row.discipline === "Física")).toMatchObject({ projects: 2, graded: 2, average: 80, highest: 90, lowest: 70 });
    });

    it("atenção: abaixo da referência do formulário; sem referência = 'Não se aplica'", () => {
        const rows = tables(byId(buildEventReportSections(baseInput(), ["attention_flag"]), "attention_flag"))[0].rows;
        expect(rows).toEqual([{ project: "Gama", form: "Banca", score: 5, reference: 6, gap: 1 }]);

        const none = buildEventReportSections(baseInput({ references: new Map([["f1", { title: "Banca", reference: null }]]) }), ["attention_flag"]);
        expect(noteText(byId(none, "attention_flag"))).toMatch(/^Não se aplica:/);
    });

    it("resumo executivo traz rótulos em PT-BR (nada de chave técnica) e a situação do resultado", () => {
        const [summary] = buildEventReportSections(baseInput({ status: "provisional" }), []);
        const labels = (summary.parts[0] as Extract<ReportPart, { type: "keyValue" }>).entries.map((entry) => entry.label);
        expect(labels).toContain("Projetos com nota");
        expect(labels.some((label) => /[a-z][A-Z]/.test(label))).toBe(false);
        const status = (summary.parts[0] as Extract<ReportPart, { type: "keyValue" }>).entries.find((entry) => entry.label === "Situação do resultado");
        expect(String(status?.value)).toMatch(/^Parcial/);
    });
});

describe("buildComparativeReportSections", () => {
    const input = () => ({
        ...baseInput(),
        validPercentagesByProject: new Map([
            ["p1", [80, 100]],
            ["p2", [90]],
        ]),
        outlierCountByProject: new Map([["p1", 1]]),
    });

    it("tabela de notas mandatória vem logo após o resumo, mesmo sem nenhum bloco opcional", () => {
        const sections = buildComparativeReportSections(input(), []);
        expect(sections.map((section) => section.id)).toEqual(["summary", "grades"]);
    });

    it("desvio padrão em pontos da escala; só com ≥ 2 avaliações válidas", () => {
        const rows = tables(byId(buildComparativeReportSections(input(), []), "grades"))[0].rows;
        expect(rows.find((row) => row.project === "Alfa")?.stdDev).toBe(1); // desvio 10 p.p. → 1 ponto na escala 0–10
        expect(rows.find((row) => row.project === "Beta")?.stdDev).toBeNull();
    });


    it("atenção reúne motivos: referência, outlier e sem nota", () => {
        const rows = tables(byId(buildComparativeReportSections(input(), ["attention_flag"]), "attention_flag"))[0].rows;
        const reasonsOf = (project: string) => String(rows.find((row) => row.project === project)?.reasons);
        expect(reasonsOf("Gama")).toMatch(/Abaixo da referência de "Banca" \(5 < 6\)/);
        expect(reasonsOf("Alfa")).toMatch(/1 avaliação\(ões\) destoante/);
        expect(reasonsOf("Delta")).toMatch(/Sem nota/);
        expect(rows.find((row) => row.project === "Beta")).toBeUndefined();
    });

    it("dispersão: nota × nº de avaliações dos projetos com nota", () => {
        const chart = parts(byId(buildComparativeReportSections(input(), ["scatter_chart"]), "scatter_chart"))[0] as Extract<ReportPart, { type: "scatterChart" }>;
        expect(chart.type).toBe("scatterChart");
        expect(chart.points).toHaveLength(3);
        expect(chart.points[0]).toMatchObject({ x: 3, y: 90 });
    });
});

describe("validPercentagesByProject", () => {
    const row = (id: string, assignment: string, evaluator: string, pct: number | null, discarded = false) => ({
        id,
        projectId: "p1",
        formAssignmentId: assignment,
        evaluatorId: evaluator,
        finalPercentage: pct,
        discarded,
    });

    it("só avaliações válidas: sem descartadas e sem nota", () => {
        const result = validPercentagesByProject([
            row("1", "a1", "e1", 50),
            row("2", "a1", "e2", 80),
            row("3", "a1", "e3", 90),
            row("4", "a1", "e4", 10, true), // descartada
            row("5", "a1", "e5", null), // sem nota
            row("6", "a2", "e1", 60), // outro vínculo
        ]);
        expect(result.get("p1")?.sort()).toEqual([50, 60, 80, 90]);
    });
});

