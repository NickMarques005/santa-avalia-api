import { describe, expect, it } from "vitest";
import { collectQuestionConfigIssues, getValidationConfigIssues } from "./questionConfigIssues.helper";

const q = (questionType: string, extra: Record<string, unknown> = {}) => ({ questionType, ...extra });

describe("getValidationConfigIssues", () => {
  it("configuração coerente não gera problema", () => {
    expect(getValidationConfigIssues(q("number", { min: 0, max: 10, step: 1 }))).toEqual([]);
    expect(getValidationConfigIssues(q("short_text"))).toEqual([]);
    expect(getValidationConfigIssues(q("checkboxes", { options: [{ id: "a" }, { id: "b" }], validation: { minSelections: 1, maxSelections: 2 } }))).toEqual([]);
  });

  it("texto: regra incompleta e regex inválida", () => {
    expect(getValidationConfigIssues(q("short_text", { validation: { category: "length", lengthOperator: "min_chars" } }))).toHaveLength(1);
    expect(getValidationConfigIssues(q("short_text", { validation: { category: "regex", regexOperator: "matches" } }))).toHaveLength(1);
    expect(getValidationConfigIssues(q("long_text", { validation: { category: "regex", regexOperator: "matches", regexPattern: "(" } }))).toEqual([
      "A expressão regular é inválida.",
    ]);
    expect(getValidationConfigIssues(q("short_text", { validation: { category: "text", textOperator: "contains" } }))).toHaveLength(1);
    expect(getValidationConfigIssues(q("short_text", { validation: { category: "text", textOperator: "is_url" } }))).toEqual([]);
  });

  it("email, number, data e hora com limites invertidos", () => {
    expect(getValidationConfigIssues(q("email", { validation: { customRegex: "[" } }))).toHaveLength(1);
    expect(getValidationConfigIssues(q("number", { min: 5, max: 1 }))).toEqual(["O valor mínimo é maior que o máximo."]);
    expect(getValidationConfigIssues(q("number", { step: 0 }))).toEqual(["O passo deve ser maior que zero."]);
    expect(getValidationConfigIssues(q("date", { validation: { minDate: "2026-10-20", maxDate: "2026-10-10" } }))).toHaveLength(1);
    expect(getValidationConfigIssues(q("time", { validation: { minTime: "18:00", maxTime: "08:00" } }))).toHaveLength(1);
  });

  it("checkboxes: min > max e min acima do número de opções", () => {
    const options = [{ id: "a" }, { id: "b" }];
    expect(getValidationConfigIssues(q("checkboxes", { options, validation: { minSelections: 3 } }))).toEqual([
      "O mínimo de seleções é maior que o número de opções.",
    ]);
    expect(getValidationConfigIssues(q("checkboxes", { options, validation: { minSelections: 2, maxSelections: 1 } }))).toContain(
      "O mínimo de seleções é maior que o máximo.",
    );
    expect(getValidationConfigIssues(q("checkboxes", { options, validation: { maxSelections: 0 } }))).toHaveLength(1);
  });

  it("grid: todas as linhas + uma por coluna com mais linhas que colunas", () => {
    const grid = { rows: ["a", "b", "c"], cols: ["x", "y"] };
    const base = { grid, activeFeatures: ["limitOneResponsePerColumn"] };
    expect(getValidationConfigIssues(q("multiple_choice_grid", { ...base, validation: { requireAllRows: true } }))).toHaveLength(1);
    expect(getValidationConfigIssues(q("multiple_choice_grid", base))).toEqual([]);
  });

  it("escala invertida", () => {
    expect(getValidationConfigIssues(q("linear_scale", { scale: { min: 5, max: 5 } }))).toHaveLength(1);
  });
});

describe("collectQuestionConfigIssues", () => {
  it("prefixa o título da pergunta", () => {
    expect(collectQuestionConfigIssues([q("number", { question: "Idade", min: 9, max: 1 })])).toEqual([
      '"Idade": O valor mínimo é maior que o máximo.',
    ]);
  });
});
