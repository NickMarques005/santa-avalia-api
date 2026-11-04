import { describe, expect, it } from "vitest";
import { countAnsweredQuestions, countFormQuestions, resolveEventEndIso } from "./evaluationListItem.helper";

describe("countFormQuestions", () => {
  it("conta só blocos de pergunta, em todas as seções", () => {
    const sections = [
      { content: [{ type: "question" }, { type: "text-block" }, { type: "question" }] },
      { content: [{ type: "question" }, { type: "divider" }] },
    ];
    expect(countFormQuestions(sections)).toBe(3);
  });

  it("tolera ausência de seções/conteúdo", () => {
    expect(countFormQuestions(undefined)).toBe(0);
    expect(countFormQuestions(null)).toBe(0);
    expect(countFormQuestions([{}, { content: null }])).toBe(0);
  });
});

describe("countAnsweredQuestions", () => {
  it("vazio, null e string vazia não contam; 0, false e lista vazia contam como resposta", () => {
    const answers = [{ answer: "texto" }, { answer: "" }, { answer: null }, { answer: 0 }, { answer: false }, { answer: [] }, { answer: ["a"] }];
    expect(countAnsweredQuestions(answers)).toBe(5);
  });

  it("sem respostas ⇒ 0", () => {
    expect(countAnsweredQuestions([])).toBe(0);
    expect(countAnsweredQuestions(undefined)).toBe(0);
  });
});

describe("resolveEventEndIso", () => {
  const planned = new Date("2026-10-10T18:00:00.000Z");
  const later = new Date("2026-10-10T20:00:00.000Z");

  it("prorrogado posterior vence o previsto; anterior ou ausente não", () => {
    expect(resolveEventEndIso({ effectiveEndAt: planned, extendedEndAt: later })).toBe(later.toISOString());
    expect(resolveEventEndIso({ effectiveEndAt: later, extendedEndAt: planned })).toBe(later.toISOString());
    expect(resolveEventEndIso({ effectiveEndAt: planned })).toBe(planned.toISOString());
    expect(resolveEventEndIso({ extendedEndAt: later })).toBe(later.toISOString());
  });

  it("sem evento ou data inválida ⇒ null", () => {
    expect(resolveEventEndIso(null)).toBeNull();
    expect(resolveEventEndIso({ effectiveEndAt: "não é data" })).toBeNull();
  });
});

describe("progresso com lógica condicional", () => {
    const sections = [
        {
            id: "s1",
            order: 0,
            content: [
                { id: "ok", order: 0, type: "question", questionType: "multiple_choice", options: [{ id: "yes" }, { id: "no" }] },
                {
                    id: "why",
                    order: 1,
                    type: "question",
                    questionType: "long_text",
                    conditional: { visibleIf: { match: "all", conditions: [{ questionId: "ok", operator: "equals", value: "no" }] } },
                },
            ],
        },
    ];

    it("pergunta oculta não entra no total nem nas respondidas", () => {
        const answers = [
            { questionId: "ok", answer: "yes" },
            { questionId: "why", answer: "rascunho antigo" },
        ] as any;
        expect(countFormQuestions(sections as any, answers)).toBe(1);
        expect(countAnsweredQuestions(answers, sections as any)).toBe(1);
    });

    it("pergunta visível conta", () => {
        const answers = [{ questionId: "ok", answer: "no" }] as any;
        expect(countFormQuestions(sections as any, answers)).toBe(2);
        expect(countAnsweredQuestions(answers, sections as any)).toBe(1);
    });
});
