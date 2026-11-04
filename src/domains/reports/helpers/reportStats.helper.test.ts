import { describe, expect, it } from "vitest";
import {
    buildScoreHistogram,
    findBelowReference,
    groupByDiscipline,
    hasAnyReference,
    makeEvaluatorLabeler,
    mean,
    populationStdDev,
    resolveFormReference,
} from "./reportStats.helper";

describe("mean / populationStdDev", () => {
    it("média vazia é null (nunca 0 por ausência)", () => {
        expect(mean([])).toBeNull();
        expect(mean([8, 9])).toBe(8.5);
    });

    it("desvio exige ≥ 2 valores", () => {
        expect(populationStdDev([])).toBeNull();
        expect(populationStdDev([7])).toBeNull();
    });

    it("desvio populacional", () => {
        expect(populationStdDev([2, 4, 4, 4, 5, 5, 7, 9])).toBe(2);
        expect(populationStdDev([8, 8, 8])).toBe(0);
    });
});

describe("buildScoreHistogram", () => {
    it("10 faixas de 1 ponto sobre a nota normalizada 0–10", () => {
        const bins = buildScoreHistogram([]);
        expect(bins).toHaveLength(10);
        expect(bins[0]).toMatchObject({ label: "0–1", from: 0, to: 1, count: 0 });
        expect(bins[9]).toMatchObject({ label: "9–10", from: 9, to: 10 });
    });

    it("faixas semiabertas; 100% cai na última", () => {
        const bins = buildScoreHistogram([0, 9.9, 10, 55, 99.9, 100]);
        expect(bins[0].count).toBe(2); // 0 e 9.9
        expect(bins[1].count).toBe(1); // 10
        expect(bins[5].count).toBe(1); // 55
        expect(bins[9].count).toBe(2); // 99.9 e 100
    });

    it("ignora valores não finitos e limita fora da faixa", () => {
        const bins = buildScoreHistogram([Number.NaN, Number.POSITIVE_INFINITY, -5, 250]);
        expect(bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(2);
        expect(bins[0].count).toBe(1);
        expect(bins[9].count).toBe(1);
    });
});

describe("makeEvaluatorLabeler", () => {
    const names = new Map<string, string | null>([
        ["b", "Beatriz"],
        ["a", "Ana"],
        ["c", null],
    ]);

    it("com nome: usa o nome, ou um rótulo neutro quando não há", () => {
        const label = makeEvaluatorLabeler(["a", "b", "c"], false, names);
        expect(label("a")).toBe("Ana");
        expect(label("c")).toBe("Avaliador sem nome");
        expect(label("zzz")).toBe("Avaliador sem nome");
    });

    it("anônimo: numera pela ordem dos ids, estável e sem vazar o nome", () => {
        const label = makeEvaluatorLabeler(["b", "a", "c", "a"], true, names);
        expect(label("a")).toBe("Avaliador 1");
        expect(label("b")).toBe("Avaliador 2");
        expect(label("c")).toBe("Avaliador 3");
        expect(label("a")).toBe("Avaliador 1");
        expect(JSON.stringify([label("a"), label("b")])).not.toMatch(/Ana|Beatriz/);
    });
});

describe("groupByDiscipline", () => {
    const disciplines = [
        { id: "d1", name: "Biologia" },
        { id: "d2", name: "Física" },
    ];
    const items = [
        { name: "P1", disciplineIds: ["d1"] },
        { name: "P2", disciplineIds: ["d1", "d2"] },
        { name: "P3", disciplineIds: [] },
        { name: "P4", disciplineIds: ["inexistente"] },
    ];

    it("projeto em N disciplinas aparece em todas; sem disciplina vai por último", () => {
        const groups = groupByDiscipline(items, disciplines);
        expect(groups.map((g) => [g.name, g.items.map((i) => i.name)])).toEqual([
            ["Biologia", ["P1", "P2"]],
            ["Física", ["P2"]],
            ["Sem disciplina", ["P3", "P4"]],
        ]);
    });

    it("grupo vazio não sai", () => {
        expect(groupByDiscipline([{ name: "P1", disciplineIds: ["d2"] }], disciplines).map((g) => g.name)).toEqual(["Física"]);
    });
});

describe("referência do formulário", () => {
    const form = (evaluation: Record<string, unknown>, title = "Banca") => ({ title, settings: { evaluation } });

    it("só vale com setAverageScore ligado e número finito", () => {
        expect(resolveFormReference(form({ setAverageScore: true, averageScore: 6 }))).toEqual({ title: "Banca", reference: 6 });
        expect(resolveFormReference(form({ setAverageScore: false, averageScore: 6 })).reference).toBeNull();
        expect(resolveFormReference(form({ setAverageScore: true })).reference).toBeNull();
        expect(resolveFormReference(form({ setAverageScore: true, averageScore: Number.NaN })).reference).toBeNull();
        expect(resolveFormReference(undefined)).toEqual({ title: null, reference: null });
    });

    it("findBelowReference: só estritamente abaixo", () => {
        const refs = new Map([
            ["f1", { title: "A", reference: 6 }],
            ["f2", { title: "B", reference: null }],
            ["f3", { title: "C", reference: 7 }],
        ]);
        const rows = findBelowReference(
            [
                { formId: "f1", score: 5.5 },
                { formId: "f2", score: 1 }, // sem referência → ignora
                { formId: "f3", score: 7 }, // igual → não é atenção
                { formId: "f9", score: 0 }, // formulário desconhecido
            ],
            refs,
        );
        expect(rows).toEqual([{ formId: "f1", formTitle: "A", score: 5.5, reference: 6, gap: 0.5 }]);
        expect(hasAnyReference(refs)).toBe(true);
        expect(hasAnyReference(new Map([["f", { title: null, reference: null }]]))).toBe(false);
    });
});
