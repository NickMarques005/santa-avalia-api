import { describe, expect, it } from "vitest";
import { collectAutoScoringIssues, collectWeightDistributionIssues } from "./autoScoringIssues.helper";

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

describe("collectWeightDistributionIssues", () => {
  const q = (percentage: number, maxPoints: number) => ({ type: "question", question: "Q", weight: { enabled: true, percentage, maxPoints } });
  const section = (title: string, percentage: number, maxPoints: number, content: ReturnType<typeof q>[]) => ({
    title,
    weight: { enabled: true, percentage, maxPoints },
    content,
  });

  it("pesos fechando ⇒ sem pendência (com folga de arredondamento)", () => {
    const sections = [section("A", 50, 5, [q(33.33, 1.67), q(33.33, 1.67), q(33.34, 1.66)]), section("B", 50, 5, [q(100, 5)])];
    expect(collectWeightDistributionIssues(sections, 10)).toEqual([]);
  });

  it("pergunta movida sem redistribuir ⇒ seção de origem não fecha", () => {
    const sections = [section("A", 50, 5, [q(33.33, 1.67)]), section("B", 50, 5, [q(100, 5)])];
    const issues = collectWeightDistributionIssues(sections, 10);
    expect(issues.join(" ")).toContain('na seção "A", os pesos das perguntas somam 33.33%');
  });

  it("seções que não somam 100%, pergunta pontuada em seção sem peso e seção com peso sem pergunta", () => {
    const issues = collectWeightDistributionIssues(
      [
        section("A", 60, 6, [q(100, 6)]),
        section("B", 60, 6, []),
        { title: "C", weight: { enabled: false }, content: [q(100, 0)] },
      ],
      10,
    );
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.stringContaining("seções somam 120.00%"),
        expect.stringContaining('a seção "B" tem peso mas nenhuma pergunta pontuada'),
        expect.stringContaining('a seção "C" tem perguntas pontuadas mas está sem peso'),
      ]),
    );
  });
});
