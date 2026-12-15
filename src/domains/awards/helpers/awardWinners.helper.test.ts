import { describe, expect, it } from "vitest";
import { matchesAwardRule, resolveAwardWinners, type AwardSelection } from "./awardWinners.helper";

const candidates = [
  { projectId: "a", finalPercentage: 92, disciplineIds: ["d1"] },
  { projectId: "b", finalPercentage: 80, disciplineIds: ["d2"] },
  { projectId: "c", finalPercentage: 79.9, disciplineIds: ["d1"] },
  { projectId: "d", finalPercentage: null, disciplineIds: ["d1"] },
];

const award = (over: Partial<AwardSelection> = {}, rule: Partial<AwardSelection["rule"]> = {}): AwardSelection => ({
  rule: { type: "minGrade", minPercentage: 80, disciplineIds: [], ...rule },
  includedProjectIds: [],
  excludedProjectIds: [],
  ...over,
});

const ids = (selection: AwardSelection) => resolveAwardWinners(selection, candidates).winners.map((w) => w.projectId);

describe("resolveAwardWinners", () => {
  it("inclui quem bate o limite exato e ignora quem não tem nota", () => {
    expect(ids(award())).toEqual(["a", "b"]);
  });

  it("aceita nota gravada com arredondamento logo abaixo do limite", () => {
    expect(matchesAwardRule(award().rule, { projectId: "x", finalPercentage: 79.9999999, disciplineIds: [] })).toBe(true);
  });

  it("filtra por disciplina", () => {
    expect(ids(award({}, { disciplineIds: ["d1"] }))).toEqual(["a"]);
  });

  it("exclui à mão e inclui à mão (até sem nota)", () => {
    const result = resolveAwardWinners(award({ excludedProjectIds: ["a"], includedProjectIds: ["d"] }), candidates);
    expect(result.winners.map((w) => [w.projectId, w.source])).toEqual([["b", "rule"], ["d", "manual"]]);
    expect(result.ruleMatchCount).toBe(2);
  });

  it("regra manual só traz os incluídos", () => {
    expect(ids(award({ includedProjectIds: ["c"] }, { type: "manual" }))).toEqual(["c"]);
  });

  it("descarta id que não é mais candidato (projeto apagado/arquivado)", () => {
    expect(ids(award({ includedProjectIds: ["zzz"] }, { type: "manual" }))).toEqual([]);
  });

  it("sem nenhum projeto com nota, a regra fica vazia", () => {
    const none = candidates.map((c) => ({ ...c, finalPercentage: null }));
    expect(resolveAwardWinners(award(), none).winners).toEqual([]);
  });
});
