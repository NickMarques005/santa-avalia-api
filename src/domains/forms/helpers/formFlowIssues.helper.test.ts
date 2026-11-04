import { describe, expect, it } from "vitest";
import { collectFormFlowIssues, FlowIssueSection, isOperatorAllowedFor } from "./formFlowIssues.helper";

const q = (id: string, order: number, extra: Record<string, unknown> = {}) => ({
  id,
  order,
  type: "question",
  questionType: "multiple_choice",
  question: id.toUpperCase(),
  options: [{ id: "yes" }, { id: "no" }],
  ...extra,
});
const section = (id: string, order: number, content: unknown[], flow?: unknown): FlowIssueSection =>
  ({ id, order, title: id, content, flow }) as FlowIssueSection;
const visibleIf = (...conditions: Record<string, unknown>[]) => ({ conditional: { visibleIf: { match: "all", conditions } } });

describe("collectFormFlowIssues", () => {
  it("sem lógica não há problemas", () => {
    expect(collectFormFlowIssues([section("s1", 0, [q("a", 0), q("b", 1)])])).toEqual([]);
  });

  it("aceita visibleIf válido (legado em array e grupo)", () => {
    const sections = [
      section("s1", 0, [
        q("a", 0),
        q("b", 1, visibleIf({ questionId: "a", operator: "equals", value: "no" })),
        q("c", 2, { conditional: { visibleIf: [{ questionId: "a", operator: "is_answered" }] } }),
      ]),
    ];
    expect(collectFormFlowIssues(sections)).toEqual([]);
  });

  it("rejeita origem inexistente, posterior ou a própria questão", () => {
    const cond = (questionId: string) => visibleIf({ questionId, operator: "is_answered" });
    const issues = collectFormFlowIssues([section("s1", 0, [q("a", 0, cond("zzz")), q("b", 1, cond("c")), q("c", 2, cond("c"))])]);
    expect(issues).toHaveLength(3);
    expect(issues[0]).toContain("não existe mais");
    expect(issues[1]).toContain("vem depois");
  });

  it("rejeita operador incompatível, valor ausente e opção inexistente", () => {
    const cond = (c: Record<string, unknown>) => visibleIf({ questionId: "a", ...c });
    const issues = collectFormFlowIssues([
      section("s1", 0, [
        q("a", 0),
        q("b", 1, cond({ operator: "gt", value: 1 })),
        q("c", 2, cond({ operator: "equals" })),
        q("d", 3, cond({ operator: "equals", value: "maybe" })),
        q("e", 4, cond({ operator: "equals", value: "no" })),
      ]),
    ]);
    expect(issues).toHaveLength(3);
  });

  it("opção Outro só vale com allowOther", () => {
    const cond = visibleIf({ questionId: "a", operator: "equals", value: "__other__" });
    expect(collectFormFlowIssues([section("s1", 0, [q("a", 0), q("b", 1, cond)])])).toHaveLength(1);
    expect(collectFormFlowIssues([section("s1", 0, [q("a", 0, { optionsConfig: { allowOther: true } }), q("b", 1, cond)])])).toEqual([]);
  });

  it("numérico exige valor numérico", () => {
    const cond = (value: unknown) => visibleIf({ questionId: "n", operator: "gte", value });
    const n = q("n", 0, { questionType: "number", options: undefined });
    expect(collectFormFlowIssues([section("s1", 0, [n, q("a", 1, cond(5))])])).toEqual([]);
    expect(collectFormFlowIssues([section("s1", 0, [n, q("a", 1, cond("abc"))])])).toHaveLength(1);
  });

  describe("fluxo da seção", () => {
    const rule = (target: string, questionId = "a") => ({
      when: { match: "all", conditions: [{ questionId, operator: "equals", value: "no" }] },
      then: { type: "goto", sectionId: target },
    });

    it("aceita goto para frente com regra sobre pergunta da própria seção", () => {
      const sections = [
        section("s1", 0, [q("a", 0)], { rules: [rule("s3")], default: { type: "continue" } }),
        section("s2", 1, [q("b", 0)]),
        section("s3", 2, [q("c", 0)]),
      ];
      expect(collectFormFlowIssues(sections)).toEqual([]);
    });

    it("rejeita goto para trás, para a mesma seção ou inexistente", () => {
      const sections = [
        section("s1", 0, [q("a", 0)], { rules: [rule("s1"), rule("nope")], default: { type: "goto", sectionId: "s1" } }),
        section("s2", 1, [q("b", 0)], { default: { type: "goto", sectionId: "s1" } }),
      ];
      expect(collectFormFlowIssues(sections)).toHaveLength(4);
    });

    it("rejeita regra sobre pergunta de seção posterior e regra vazia", () => {
      const sections = [
        section("s1", 0, [q("a", 0)], {
          rules: [rule("s2", "b"), { when: { match: "all", conditions: [] }, then: { type: "submit" } }],
          default: { type: "continue" },
        }),
        section("s2", 1, [q("b", 0)]),
      ];
      expect(collectFormFlowIssues(sections)).toHaveLength(2);
    });

    it("exige ação padrão e limita o número de regras", () => {
      const many = Array.from({ length: 21 }, () => rule("s2"));
      const sections = [section("s1", 0, [q("a", 0)], { rules: many }), section("s2", 1, [q("b", 0)])];
      expect(collectFormFlowIssues(sections)).toHaveLength(2);
    });
  });
});

describe("isOperatorAllowedFor", () => {
  it("operador numérico não serve para escolha e vice-versa", () => {
    expect(isOperatorAllowedFor("number", "gte")).toBe(true);
    expect(isOperatorAllowedFor("multiple_choice", "gte")).toBe(false);
    expect(isOperatorAllowedFor("multiple_choice", "equals")).toBe(true);
    expect(isOperatorAllowedFor("file_upload", "equals")).toBe(false);
    expect(isOperatorAllowedFor("file_upload", "is_answered")).toBe(true);
  });
});
