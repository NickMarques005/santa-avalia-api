import { describe, expect, it } from "vitest";
import { buildPresentationSettingsUpdate } from "./presentationSettings.helper";
import type { PresentationGradeScale } from "./presentationFormGrades.helper";

const saved: PresentationGradeScale = { maxGrade: 10, passingGrade: 6, syncFormGrades: true };

describe("buildPresentationSettingsUpdate — nota máxima e nota de corte", () => {
  it("aceita corte abaixo da nota máxima nova", () => {
    const set = buildPresentationSettingsUpdate("draft", { grading: { maxGrade: 100, passingGrade: 70 } }, [], saved);
    expect(set).toMatchObject({ "settings.grading.maxGrade": 100, "settings.grading.passingGrade": 70 });
  });

  it("recusa corte igual ou acima da nota máxima", () => {
    expect(() => buildPresentationSettingsUpdate("draft", { grading: { passingGrade: 10 } }, [], saved)).toThrow(/menor que a nota máxima/);
  });

  it("compara o corte salvo quando só a nota máxima muda", () => {
    expect(() => buildPresentationSettingsUpdate("draft", { grading: { maxGrade: 5 } }, [], saved)).toThrow(/menor que a nota máxima/);
  });

  it("nota máxima e padronização só no rascunho", () => {
    expect(() => buildPresentationSettingsUpdate("in_progress", { grading: { maxGrade: 100 } }, [], saved)).toThrow(/antes de iniciar/);
    expect(() => buildPresentationSettingsUpdate("in_progress", { grading: { syncFormGrades: false } }, [], saved)).toThrow(
      /antes de iniciar/,
    );
  });

  it("encerrada: corte ainda muda, dentro da escala salva", () => {
    expect(buildPresentationSettingsUpdate("finished", { grading: { passingGrade: 7 } }, [], saved)).toEqual({
      "settings.grading.passingGrade": 7,
    });
    expect(() => buildPresentationSettingsUpdate("finished", { grading: { passingGrade: 12 } }, [], saved)).toThrow();
  });
});
