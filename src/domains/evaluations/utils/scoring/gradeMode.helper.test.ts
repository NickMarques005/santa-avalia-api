import { describe, expect, it } from "vitest";
import { DEFAULT_MAX_SCORE, gradeToPercentage, resolveGradeMode, resolveMaxScore, roundGrade } from "./gradeMode.helper";

const settings = (evaluation: Record<string, unknown>) => ({ evaluation }) as any;

describe("resolveGradeMode", () => {
  it.each([
    ["enabled", undefined, "calculated"],
    ["enabled", false, "calculated"],
    ["enabled", true, "calculated"], // R2: a flag é ignorada com scoring ligado — calculada e manual nunca coexistem
    ["none", true, "manual"],
    ["none", false, "none"],
    ["none", undefined, "none"],
    [undefined, true, "manual"], // form antigo sem scoringMode: o opt-in manual ainda vale
    [undefined, undefined, "none"],
  ])("scoringMode=%s requireManualFinalGrade=%s → %s", (scoringMode, requireManualFinalGrade, expected) => {
    expect(resolveGradeMode(settings({ scoringMode, requireManualFinalGrade }))).toBe(expected);
  });

  it("sem settings (form legado) → none", () => {
    expect(resolveGradeMode(undefined)).toBe("none");
    expect(resolveGradeMode(null)).toBe("none");
    expect(resolveGradeMode({})).toBe("none");
    expect(resolveGradeMode({ evaluation: null })).toBe("none");
  });

  it("só `true` estrito liga o modo manual (valor truthy qualquer não conta)", () => {
    expect(resolveGradeMode(settings({ scoringMode: "none", requireManualFinalGrade: "true" }))).toBe("none");
    expect(resolveGradeMode(settings({ scoringMode: "none", requireManualFinalGrade: 1 }))).toBe("none");
  });
});

describe("resolveMaxScore", () => {
  it("settings.evaluation.maxScore ganha de scoring.maxScore", () => {
    expect(resolveMaxScore({ settings: settings({ maxScore: 100 }), scoring: { maxScore: 10 } })).toBe(100);
  });

  it("sem escala nas settings usa scoring.maxScore; sem nenhuma, 10", () => {
    expect(resolveMaxScore({ settings: settings({}), scoring: { maxScore: 20 } })).toBe(20);
    expect(resolveMaxScore({ settings: settings({}), scoring: {} })).toBe(DEFAULT_MAX_SCORE);
    expect(resolveMaxScore({})).toBe(10);
  });

  it.each([0, -5, Number.NaN, Number.POSITIVE_INFINITY, "100" as unknown as number, null as unknown as number])(
    "escala inválida (%s) nas settings cai para a próxima fonte",
    (invalid) => {
      expect(resolveMaxScore({ settings: settings({ maxScore: invalid }), scoring: { maxScore: 50 } })).toBe(50);
      expect(resolveMaxScore({ settings: settings({ maxScore: invalid }) })).toBe(10);
    },
  );
});

describe("arredondamento e percentual", () => {
  it("roundGrade arredonda a 2 casas", () => {
    expect(roundGrade(8.456)).toBe(8.46);
    expect(roundGrade(8.454)).toBe(8.45);
    expect(roundGrade(7)).toBe(7);
  });

  it("gradeToPercentage normaliza pela escala (nota 87,5 de 100 e 8,75 de 10 são o mesmo percentual)", () => {
    expect(gradeToPercentage(87.5, 100)).toBe(87.5);
    expect(gradeToPercentage(8.75, 10)).toBe(87.5);
    expect(gradeToPercentage(0, 10)).toBe(0);
    expect(gradeToPercentage(10, 10)).toBe(100);
    expect(gradeToPercentage(1, 3)).toBe(33.33);
  });
});
