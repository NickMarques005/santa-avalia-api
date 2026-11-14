import { describe, expect, it } from "vitest";
import { classifyFormRevision, collectAnswerUsage, stableStringify, type RevisionFormSide } from "./formRevisionClassifier.helper";

const q = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    type: "question",
    order: 0,
    activeFeatures: [],
    questionType: "multiple_choice",
    question: `Pergunta ${id}`,
    options: [
        { id: "a", label: "A", weight: { enabled: true, points: 1 } },
        { id: "b", label: "B", weight: { enabled: true, points: 2 } },
    ],
    weight: { enabled: true, percentage: 100, maxPoints: 10, scoringType: "auto" },
    ...extra,
});

const form = (questions: Record<string, unknown>[], settings: Record<string, unknown> = { evaluation: { scoringMode: "enabled", maxScore: 10 } }) =>
    ({
        sections: [{ id: "s1", title: "S1", order: 0, content: questions, weight: { enabled: true, percentage: 100, maxPoints: 10 } }],
        settings,
    }) as unknown as RevisionFormSide;

const usageOf = (answers: { questionId: string; answer: unknown }[]) =>
    collectAnswerUsage([{ status: "completed", answers: answers.map((a) => ({ ...a, sectionId: "s1", questionType: "x" })) as any }]);

describe("collectAnswerUsage", () => {
    it("conta respostas não vazias, opções marcadas (Outro como __other__) e índices de grade", () => {
        const usage = usageOf([
            { questionId: "q1", answer: "a" },
            { questionId: "q2", answer: ["b", "__other__:texto"] },
            { questionId: "q3", answer: { "0": "0-1", "2": "2-0" } },
            { questionId: "q4", answer: "" },
        ]);
        expect(usage.get("q1")?.optionIds).toEqual(new Set(["a"]));
        expect(usage.get("q2")?.optionIds).toEqual(new Set(["b", "__other__"]));
        expect(usage.get("q3")).toMatchObject({ maxRowIndex: 2, maxColIndex: 1 });
        expect(usage.has("q4")).toBe(false);
    });
});

describe("stableStringify", () => {
    it("ignora ordem de chaves, _id e undefined", () => {
        expect(stableStringify({ b: 1, a: 2, _id: "x", c: undefined })).toBe(stableStringify({ a: 2, b: 1 }));
    });
});

describe("classifyFormRevision", () => {
    it("sem mudança ⇒ nada a fazer", () => {
        const result = classifyFormRevision(form([q("q1")]), form([q("q1")]), new Map());
        expect(result).toMatchObject({ hasChanges: false, blocks: [], affectsGrades: false });
    });

    it("texto editado não afeta nota; peso de opção afeta", () => {
        const text = classifyFormRevision(form([q("q1")]), form([q("q1", { question: "Novo enunciado" })]), new Map());
        expect(text.changes.map((c) => c.kind)).toEqual(["question_edited"]);
        expect(text.affectsGrades).toBe(false);

        const points = classifyFormRevision(
            form([q("q1")]),
            form([q("q1", { options: [{ id: "a", label: "A", weight: { enabled: true, points: 5 } }, { id: "b", label: "B", weight: { enabled: true, points: 2 } }] })]),
            new Map(),
        );
        expect(points.changes.map((c) => c.kind)).toEqual(["question_scoring_changed"]);
        expect(points.affectsGrades).toBe(true);
    });

    it("questão nova vira addedQuestionIds; removida com resposta pede confirmação", () => {
        const result = classifyFormRevision(form([q("q1")]), form([q("q2")]), usageOf([{ questionId: "q1", answer: "a" }]));
        expect(result.addedQuestionIds).toEqual(["q2"]);
        expect(result.removedAnsweredQuestions).toEqual([{ questionId: "q1", title: "Pergunta q1", answeredCount: 1 }]);
        expect(result.blocks).toEqual([]);
    });

    it("bloqueia: tipo trocado, opção marcada removida, Outro marcado desativado", () => {
        const usage = usageOf([{ questionId: "q1", answer: "a" }, { questionId: "q2", answer: "__other__:x" }]);
        const published = form([q("q1"), q("q2", { optionsConfig: { allowOther: true } })]);
        const result = classifyFormRevision(
            published,
            form([q("q1", { questionType: "dropdown", options: [{ id: "b", label: "B" }] }), q("q2", { optionsConfig: { allowOther: false } })]),
            usage,
        );
        expect(result.blocks.map((b) => b.code).sort()).toEqual(["OPTION_IN_USE_REMOVED", "OTHER_OPTION_IN_USE_REMOVED", "QUESTION_TYPE_CHANGED"]);
    });

    it("remover opção que ninguém marcou é permitido", () => {
        const result = classifyFormRevision(form([q("q1")]), form([q("q1", { options: [{ id: "a", label: "A", weight: { enabled: true, points: 1 } }] })]), usageOf([{ questionId: "q1", answer: "a" }]));
        expect(result.blocks).toEqual([]);
    });

    it("grade respondida: acrescentar no fim ok; encolher bloqueia", () => {
        const grid = (rows: string[]) => q("g", { questionType: "multiple_choice_grid", options: [], grid: { rows, cols: ["x", "y"] } });
        const usage = usageOf([{ questionId: "g", answer: { "0": "0-1" } }]);
        expect(classifyFormRevision(form([grid(["l1", "l2"])]), form([grid(["l1", "l2", "l3"])]), usage).blocks).toEqual([]);
        expect(classifyFormRevision(form([grid(["l1", "l2"])]), form([grid(["l1"])]), usage).blocks[0]?.code).toBe("GRID_ITEM_IN_USE_REMOVED");
    });

    it("escala respondida não muda mín/máx (rótulos sim)", () => {
        const scale = (max: number, label = "") => q("s", { questionType: "linear_scale", options: [], scale: { min: 1, max, minLabel: label } });
        const usage = usageOf([{ questionId: "s", answer: 3 }]);
        expect(classifyFormRevision(form([scale(5)]), form([scale(5, "baixo")]), usage).blocks).toEqual([]);
        expect(classifyFormRevision(form([scale(5)]), form([scale(10)]), usage).blocks[0]?.code).toBe("SCALE_CHANGED_WITH_ANSWERS");
    });

    it("manual respondida: pontos/rubrica travados; virar manual também", () => {
        const manual = (maxPoints: number) => q("m", { questionType: "long_text", options: [], weight: { enabled: true, percentage: 100, maxPoints, scoringType: "manual" } });
        const usage = usageOf([{ questionId: "m", answer: "texto" }]);
        expect(classifyFormRevision(form([manual(10)]), form([manual(10)]), usage).blocks).toEqual([]);
        expect(classifyFormRevision(form([manual(10)]), form([manual(5)]), usage).blocks[0]?.code).toBe("MANUAL_SCORING_CHANGED_WITH_ANSWERS");
        const auto = q("m", { questionType: "long_text", options: [], weight: { enabled: false, percentage: 0, maxPoints: 0, scoringType: "none" } });
        expect(classifyFormRevision(form([auto]), form([manual(10)]), usage).blocks[0]?.code).toBe("MANUAL_SCORING_CHANGED_WITH_ANSWERS");
        // sem resposta: livre
        expect(classifyFormRevision(form([manual(10)]), form([manual(5)]), new Map()).blocks).toEqual([]);
    });

    it("modo da nota não muda; escala muda e renota", () => {
        const none = classifyFormRevision(form([q("q1")]), form([q("q1")], { evaluation: { scoringMode: "none" } }), new Map());
        expect(none.blocks[0]?.code).toBe("GRADE_MODE_CHANGED");
        const scale = classifyFormRevision(form([q("q1")]), form([q("q1")], { evaluation: { scoringMode: "enabled", maxScore: 20 } }), new Map());
        expect(scale).toMatchObject({ blocks: [], affectsGrades: true });
    });

    it("condição alterada é mudança de lógica (renota)", () => {
        const result = classifyFormRevision(
            form([q("q1"), q("q2")]),
            form([q("q1"), q("q2", { conditional: { visibleIf: { match: "all", conditions: [{ questionId: "q1", operator: "equals", value: "a" }] } } })]),
            new Map(),
        );
        expect(result.changes.map((c) => c.kind)).toEqual(["logic_changed"]);
        expect(result.affectsGrades).toBe(true);
    });
});
