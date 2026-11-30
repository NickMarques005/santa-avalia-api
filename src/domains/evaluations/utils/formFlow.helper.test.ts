import { describe, expect, it } from "vitest";
import type { IFormSection } from "@domains/forms/models/form.model.types";
import { evaluateCondition, normalizeVisibilityRule, resolveFormFlow } from "./formFlow.helper";

const question = (id: string, extra: Record<string, unknown> = {}) =>
  ({ type: "question", id, order: 0, activeFeatures: [], questionType: "short_text", question: id, ...extra }) as any;

const showIf = (visibleIf: unknown) => ({ conditional: { visibleIf } });

const section = (id: string, content: unknown[], extra: Record<string, unknown> = {}) =>
  ({ id, order: 0, content, ...extra }) as IFormSection;

const flowOf = (sections: IFormSection[], answers: Record<string, unknown> = {}) => {
  const result = resolveFormFlow(sections, new Map(Object.entries(answers)));
  return { sections: [...result.reachableSectionIds], questions: [...result.activeQuestionIds].sort() };
};

describe("evaluateCondition", () => {
  const cond = (operator: string, value?: string | number | boolean) => ({ questionId: "q", operator, value }) as any;

  it("equals / not_equals comparam escolhas, números e texto sem diferenciar caixa", () => {
    expect(evaluateCondition(cond("equals", "no"), "no", true)).toBe(true);
    expect(evaluateCondition(cond("equals", "no"), "yes", true)).toBe(false);
    expect(evaluateCondition(cond("equals", "NO"), "no", true)).toBe(true);
    expect(evaluateCondition(cond("equals", 3), "3", true)).toBe(true);
    expect(evaluateCondition(cond("not_equals", "no"), "yes", true)).toBe(true);
    expect(evaluateCondition(cond("not_equals", "no"), undefined, true)).toBe(true);
  });

  it('"Outro" casa pelo id reservado, qualquer que seja o texto digitado', () => {
    expect(evaluateCondition(cond("equals", "__other__"), "__other__:alguma coisa", true)).toBe(true);
    expect(evaluateCondition(cond("contains", "__other__"), ["a", "__other__:x"], true)).toBe(true);
  });

  it("contains / not_contains: checkboxes por item, texto por trecho", () => {
    expect(evaluateCondition(cond("contains", "a"), ["a", "b"], true)).toBe(true);
    expect(evaluateCondition(cond("contains", "c"), ["a", "b"], true)).toBe(false);
    expect(evaluateCondition(cond("not_contains", "c"), ["a", "b"], true)).toBe(true);
    expect(evaluateCondition(cond("contains", "mar"), "Amarelo", true)).toBe(true);
  });

  it("equals em checkboxes exige exatamente aquela única opção", () => {
    expect(evaluateCondition(cond("equals", "a"), ["a"], true)).toBe(true);
    expect(evaluateCondition(cond("equals", "a"), ["a", "b"], true)).toBe(false);
  });

  it("gt/gte/lt/lte só valem para números", () => {
    expect(evaluateCondition(cond("gt", 3), 4, true)).toBe(true);
    expect(evaluateCondition(cond("gt", 3), 3, true)).toBe(false);
    expect(evaluateCondition(cond("gte", 3), 3, true)).toBe(true);
    expect(evaluateCondition(cond("lt", 3), "2", true)).toBe(true);
    expect(evaluateCondition(cond("lte", 3), 4, true)).toBe(false);
    expect(evaluateCondition(cond("gt", 3), "abc", true)).toBe(false);
    expect(evaluateCondition(cond("gt", 3), undefined, true)).toBe(false);
  });

  it("is_answered / is_empty seguem a mesma noção de resposta vazia da obrigatoriedade", () => {
    expect(evaluateCondition(cond("is_answered"), "x", true)).toBe(true);
    expect(evaluateCondition(cond("is_answered"), [], true)).toBe(false);
    expect(evaluateCondition(cond("is_answered"), { r1: "" }, true)).toBe(false);
    expect(evaluateCondition(cond("is_empty"), "", true)).toBe(true);
    expect(evaluateCondition(cond("is_empty"), ["a"], true)).toBe(false);
  });

  it("origem inativa: tudo falso, exceto is_empty", () => {
    expect(evaluateCondition(cond("equals", "no"), "no", false)).toBe(false);
    expect(evaluateCondition(cond("not_equals", "no"), "yes", false)).toBe(false);
    expect(evaluateCondition(cond("is_answered"), "x", false)).toBe(false);
    expect(evaluateCondition(cond("is_empty"), "x", false)).toBe(true);
  });
});

describe("normalizeVisibilityRule", () => {
  it("array legado vira match all; regra vazia não restringe", () => {
    const legacy = [{ questionId: "a", operator: "equals", value: 1 }] as any;
    expect(normalizeVisibilityRule(legacy)).toEqual({ match: "all", conditions: legacy });
    expect(normalizeVisibilityRule([])).toBeUndefined();
    expect(normalizeVisibilityRule({ match: "any", conditions: [] })).toBeUndefined();
    expect(normalizeVisibilityRule(undefined)).toBeUndefined();
  });
});

describe("resolveFormFlow — visibilidade", () => {
  const form = [
    section("s1", [
      question("q7", { questionType: "multiple_choice" }),
      question("q8", showIf({ match: "all", conditions: [{ questionId: "q7", operator: "equals", value: "no" }] })),
    ]),
  ];

  it("mostra a questão condicional só quando a regra vale", () => {
    expect(flowOf(form, { q7: "no" }).questions).toEqual(["q7", "q8"]);
    expect(flowOf(form, { q7: "yes" }).questions).toEqual(["q7"]);
    expect(flowOf(form, {}).questions).toEqual(["q7"]);
  });

  it("aceita o formato legado (array)", () => {
    const legacy = [section("s1", [question("a"), question("b", showIf([{ questionId: "a", operator: "equals", value: "x" }]))])];
    expect(flowOf(legacy, { a: "x" }).questions).toEqual(["a", "b"]);
    expect(flowOf(legacy, { a: "y" }).questions).toEqual(["a"]);
  });

  it("match any vs all", () => {
    const conditions = [
      { questionId: "a", operator: "equals", value: "1" },
      { questionId: "b", operator: "equals", value: "2" },
    ];
    const build = (match: string) => [section("s1", [question("a"), question("b"), question("c", showIf({ match, conditions }))])];
    expect(flowOf(build("any"), { a: "1" }).questions).toContain("c");
    expect(flowOf(build("all"), { a: "1" }).questions).not.toContain("c");
    expect(flowOf(build("all"), { a: "1", b: "2" }).questions).toContain("c");
  });

  it("cadeia: quem depende de uma questão oculta também fica oculto (mesmo com resposta guardada)", () => {
    const chain = [
      section("s1", [
        question("a"),
        question("b", showIf([{ questionId: "a", operator: "equals", value: "x" }])),
        question("c", showIf([{ questionId: "b", operator: "equals", value: "y" }])),
      ]),
    ];
    expect(flowOf(chain, { a: "x", b: "y" }).questions).toEqual(["a", "b", "c"]);
    expect(flowOf(chain, { a: "z", b: "y" }).questions).toEqual(["a"]);
  });

  it("origem declarada DEPOIS da questão nunca é satisfeita (sem ciclo)", () => {
    const later = [
      section("s1", [
        question("a", showIf([{ questionId: "b", operator: "equals", value: "x" }])),
        question("b"),
      ]),
    ];
    expect(flowOf(later, { b: "x" }).questions).toEqual(["b"]);
  });

  it("origem em outra seção (anterior) funciona", () => {
    const cross = [
      section("s1", [question("a")]),
      section("s2", [question("b", showIf([{ questionId: "a", operator: "is_answered" }]))]),
    ];
    expect(flowOf(cross, { a: "x" }).questions).toEqual(["a", "b"]);
    expect(flowOf(cross, {}).questions).toEqual(["a"]);
  });

  it("conteúdo que não é questão é ignorado", () => {
    const content = [section("s1", [{ type: "title-description", id: "t", order: 0 }, question("a")])];
    expect(flowOf(content).questions).toEqual(["a"]);
  });
});

describe("resolveFormFlow — fluxo entre seções", () => {
  const plain = (id: string, extra: Record<string, unknown> = {}) => section(id, [question(`${id}q`)], extra);

  it("sem flow: percorre tudo em ordem", () => {
    expect(flowOf([plain("s1"), plain("s2"), plain("s3")]).sections).toEqual(["s1", "s2", "s3"]);
  });

  it("endAction legado submit encerra o fluxo ali", () => {
    const sections = [plain("s1"), plain("s2", { endAction: "submit" }), plain("s3")];
    const result = flowOf(sections);
    expect(result.sections).toEqual(["s1", "s2"]);
    expect(result.questions).toEqual(["s1q", "s2q"]);
  });

  it("flow.default goto pula as seções do meio", () => {
    const sections = [plain("s1", { flow: { default: { type: "goto", sectionId: "s3" } } }), plain("s2"), plain("s3")];
    expect(flowOf(sections).sections).toEqual(["s1", "s3"]);
  });

  it("regra por resposta decide; sem regra satisfeita vale o default", () => {
    const rules = [
      { when: { match: "all", conditions: [{ questionId: "s1q", operator: "equals", value: "pular" }] }, then: { type: "goto", sectionId: "s3" } },
      { when: { match: "all", conditions: [{ questionId: "s1q", operator: "equals", value: "fim" }] }, then: { type: "submit" } },
    ];
    const sections = [plain("s1", { flow: { rules, default: { type: "continue" } } }), plain("s2"), plain("s3")];
    expect(flowOf(sections, { s1q: "pular" }).sections).toEqual(["s1", "s3"]);
    expect(flowOf(sections, { s1q: "fim" }).sections).toEqual(["s1"]);
    expect(flowOf(sections, { s1q: "outro" }).sections).toEqual(["s1", "s2", "s3"]);
  });

  it("primeira regra satisfeita vence", () => {
    const any = { match: "all", conditions: [{ questionId: "s1q", operator: "is_answered" }] };
    const rules = [
      { when: any, then: { type: "submit" } },
      { when: any, then: { type: "goto", sectionId: "s3" } },
    ];
    expect(flowOf([plain("s1", { flow: { rules, default: { type: "continue" } } }), plain("s2")], { s1q: "x" }).sections).toEqual(["s1"]);
  });

  it("regra que olha questão oculta da própria seção não dispara", () => {
    const hidden = section("s1", [
      question("a"),
      question("b", showIf([{ questionId: "a", operator: "equals", value: "x" }])),
    ], {
      flow: {
        rules: [{ when: { match: "all", conditions: [{ questionId: "b", operator: "equals", value: "y" }] }, then: { type: "submit" } }],
        default: { type: "continue" },
      },
    });
    expect(flowOf([hidden, plain("s2")], { a: "z", b: "y" }).sections).toEqual(["s1", "s2"]);
  });

  it("goto para trás, para si mesmo ou para seção inexistente vira continuar (sem laço)", () => {
    for (const sectionId of ["s1", "s2", "inexistente"]) {
      const sections = [plain("s1"), plain("s2", { flow: { default: { type: "goto", sectionId } } }), plain("s3")];
      expect(flowOf(sections).sections).toEqual(["s1", "s2", "s3"]);
    }
  });

  it("condição de seção pulada nunca é satisfeita", () => {
    const sections = [
      plain("s1", { flow: { default: { type: "goto", sectionId: "s3" } } }),
      plain("s2"),
      section("s3", [question("c", showIf([{ questionId: "s2q", operator: "equals", value: "x" }]))]),
    ];
    expect(flowOf(sections, { s2q: "x" }).questions).toEqual(["s1q"]);
  });
});
