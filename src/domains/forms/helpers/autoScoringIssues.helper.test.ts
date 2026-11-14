import { describe, expect, it } from "vitest";
import { collectAutoScoringIssues } from "./autoScoringIssues.helper";

const auto = { enabled: true, scoringType: "auto" };
const q = (questionType: string, extra: Record<string, unknown> = {}) => ({
  type: "question",
  questionType,
  question: questionType,
  weight: auto,
  ...extra,
});
const sections = (...content: ReturnType<typeof q>[]) => [{ weight: { enabled: true }, content }];

describe("collectAutoScoringIssues", () => {
  it("acusa escolha e grade automáticas sem nenhum ponto", () => {
    expect(
      collectAutoScoringIssues(
        sections(
          q("checkboxes", { options: [{}, {}] }),
          q("multiple_choice", { options: [{ weight: { enabled: true, points: 0 } }] }),
          q("checkbox_grid", { gridWeights: { enabled: false, weights: {} } }),
          q("multiple_choice_grid"),
        ),
      ),
    ).toEqual(['"checkboxes"', '"multiple_choice"', '"checkbox_grid"', '"multiple_choice_grid"']);
  });

  it("aceita quando há ponto em opção, no Outro ou em célula", () => {
    expect(
      collectAutoScoringIssues(
        sections(
          q("checkboxes", { options: [{ weight: { enabled: true, points: 1 } }] }),
          q("dropdown", { options: [{}], optionsConfig: { allowOther: true, otherWeight: { enabled: true, points: 2 } } }),
          q("checkbox_grid", { gridWeights: { enabled: true, weights: { "A-B": 1 } } }),
        ),
      ),
    ).toEqual([]);
  });

  it("ignora manual, escala, peso desligado e seção sem peso", () => {
    expect(collectAutoScoringIssues(sections(q("checkboxes", { weight: { enabled: true, scoringType: "manual" } })))).toEqual([]);
    expect(collectAutoScoringIssues(sections(q("rating"), q("checkboxes", { weight: { enabled: false } })))).toEqual([]);
    expect(collectAutoScoringIssues([{ weight: { enabled: false }, content: [q("checkboxes")] }])).toEqual([]);
  });
});
