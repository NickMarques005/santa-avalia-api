import { describe, expect, it } from "vitest";
import { normalizeFormSettings } from "./normalizeFormSettings";
import { DEFAULT_FORM_SETTINGS } from "./defaultFormSettings";
import type { IFormSettings } from "@domains/forms/models/form.model.types";

const withEvaluation = (evaluation: Partial<NonNullable<IFormSettings["evaluation"]>>): IFormSettings => ({
  ...DEFAULT_FORM_SETTINGS,
  evaluation: { ...DEFAULT_FORM_SETTINGS.evaluation, ...evaluation },
});

describe("normalizeFormSettings — nota média x nota máxima", () => {
  const base = withEvaluation({ scoringMode: "enabled", maxScore: 10, setAverageScore: true, averageScore: 6 });

  it("aceita média abaixo da nota máxima", () => {
    const out = normalizeFormSettings({ evaluation: { averageScore: 7.5 } }, base);
    expect(out.evaluation?.averageScore).toBe(7.5);
  });

  it("recusa média igual ou acima da nota máxima, e média zero", () => {
    expect(() => normalizeFormSettings({ evaluation: { averageScore: 10 } }, base)).toThrow(/menor que a nota máxima/);
    expect(() => normalizeFormSettings({ evaluation: { averageScore: 0 } }, base)).toThrow(/maior que 0/);
  });

  it("mudando só a nota máxima, a média acompanha na mesma proporção", () => {
    expect(normalizeFormSettings({ evaluation: { maxScore: 100 } }, base).evaluation?.averageScore).toBe(60);
    expect(normalizeFormSettings({ evaluation: { maxScore: 5 } }, base).evaluation?.averageScore).toBe(3);
  });

  it("escala e média enviadas juntas: vale o que veio, validado", () => {
    expect(normalizeFormSettings({ evaluation: { maxScore: 100, averageScore: 70 } }, base).evaluation?.averageScore).toBe(70);
    expect(() => normalizeFormSettings({ evaluation: { maxScore: 100, averageScore: 120 } }, base)).toThrow();
  });

  it("média ligada sem valor é recusada", () => {
    const noValue = withEvaluation({ maxScore: 10, setAverageScore: false, averageScore: undefined });
    expect(() => normalizeFormSettings({ evaluation: { setAverageScore: true } }, noValue)).toThrow(/Informe a nota média/);
    expect(normalizeFormSettings({ evaluation: { setAverageScore: true, averageScore: 5 } }, noValue).evaluation?.averageScore).toBe(5);
  });

  it("média desligada não é validada", () => {
    const off = withEvaluation({ maxScore: 10, setAverageScore: false, averageScore: 50 });
    expect(() => normalizeFormSettings({ evaluation: { showWeightsToEvaluator: true } }, off)).not.toThrow();
  });
});
