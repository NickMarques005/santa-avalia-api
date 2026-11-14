import { describe, expect, it } from "vitest";
import {
  MIN_EVALUATIONS_FOR_OUTLIER,
  consolidateAssignment,
  consolidateProject,
  isValidEvaluation,
  rankResults,
  resolveDisplayMaxScore,
  resolveEventDisplayMaxScore,
  type ConsolidationEvaluationInput,
  type FormScoreInput,
} from "./consolidation.helper";

let seq = 0;
const ev = (finalPercentage: number | null, patch: Partial<ConsolidationEvaluationInput> = {}): ConsolidationEvaluationInput => {
  seq += 1;
  return { id: `e${seq}`, evaluatorId: `u${seq}`, finalPercentage, discarded: false, ...patch };
};

describe("isValidEvaluation", () => {
  it("válida = tem percentual e não está descartada", () => {
    expect(isValidEvaluation({ finalPercentage: 0, discarded: false })).toBe(true); // 0 é nota, não ausência
    expect(isValidEvaluation({ finalPercentage: null, discarded: false })).toBe(false);
    expect(isValidEvaluation({ finalPercentage: 80, discarded: true })).toBe(false);
    expect(isValidEvaluation({ finalPercentage: Number.NaN, discarded: false })).toBe(false);
  });
});

describe("consolidateAssignment — média", () => {
  it("média simples em percentual, convertida para a escala do formulário", () => {
    const r = consolidateAssignment({ evaluations: [ev(80), ev(60), ev(70)], method: "simpleMean", maxScore: 10 });
    expect(r.percentage).toBe(70);
    expect(r.score).toBe(7);
    expect(r.considered).toBe(3);
    expect(r.discarded).toBe(0);
    expect(r.effectiveMethod).toBe("simpleMean");
    expect(r.weightsFallback).toBe(false);
  });

  it("arredonda a 2 casas", () => {
    const r = consolidateAssignment({ evaluations: [ev(80), ev(80), ev(70)], method: "simpleMean", maxScore: 10 });
    expect(r.percentage).toBe(76.67);
    expect(r.score).toBe(7.67);
  });

  it("descartada sai da média mas continua listada", () => {
    const keep = ev(80);
    const drop = ev(20, { discarded: true });
    const r = consolidateAssignment({ evaluations: [keep, ev(60), drop], method: "simpleMean", maxScore: 10 });
    expect(r.percentage).toBe(70);
    expect(r.considered).toBe(2);
    expect(r.discarded).toBe(1);
    expect(r.entries.map((e) => e.evaluationId)).toContain(drop.id);
    expect(r.entries.find((e) => e.evaluationId === drop.id)).toMatchObject({ discarded: true, percentage: 20 });
  });

  it("avaliação sem nota (null) não entra nem é listada; 0% entra", () => {
    const none = ev(null);
    const r = consolidateAssignment({ evaluations: [none, ev(0), ev(100)], method: "simpleMean", maxScore: 10 });
    expect(r.percentage).toBe(50);
    expect(r.considered).toBe(2);
    expect(r.entries.some((e) => e.evaluationId === none.id)).toBe(false);
  });

  it("sem nenhuma válida ⇒ percentual null (nunca 0)", () => {
    const r = consolidateAssignment({ evaluations: [ev(null), ev(90, { discarded: true })], method: "simpleMean", maxScore: 10 });
    expect(r.percentage).toBeNull();
    expect(r.score).toBeNull();
    expect(r.considered).toBe(0);
    expect(r.entries.every((e) => e.deviation === null && !e.outlier)).toBe(true);
  });

  it("escala não-padrão: pontos = percentual × maxScore", () => {
    const r = consolidateAssignment({ evaluations: [ev(50), ev(100)], method: "simpleMean", maxScore: 100 });
    expect(r.percentage).toBe(75);
    expect(r.score).toBe(75);
    expect(r.entries.map((e) => e.grade)).toEqual([50, 100]);
  });

  it("maxScore inválido cai na escala padrão (10)", () => {
    const r = consolidateAssignment({ evaluations: [ev(80)], method: "simpleMean", maxScore: 0 });
    expect(r.score).toBe(8);
  });
});

describe("consolidateAssignment — média ponderada", () => {
  it("pondera pelo peso do avaliador", () => {
    const a = ev(100, { evaluatorId: "A" });
    const b = ev(40, { evaluatorId: "B" });
    const r = consolidateAssignment({
      evaluations: [a, b],
      method: "weightedMean",
      weightByEvaluator: new Map([["A", 75], ["B", 25]]),
      maxScore: 10,
    });
    expect(r.percentage).toBe(85);
    expect(r.effectiveMethod).toBe("weightedMean");
    expect(r.weightsFallback).toBe(false);
    expect(r.entries.map((e) => e.weight)).toEqual([75, 25]);
  });

  it("peso não definido vale a média dos pesos definidos (quem entra sem configuração não some)", () => {
    const r = consolidateAssignment({
      evaluations: [ev(100, { evaluatorId: "A" }), ev(0, { evaluatorId: "B" }), ev(40, { evaluatorId: "C" })],
      method: "weightedMean",
      weightByEvaluator: new Map<string, number | null>([["A", 60], ["B", 20], ["C", null]]),
      maxScore: 10,
    });
    expect(r.entries.find((e) => e.evaluatorId === "C")?.weight).toBe(40);
    expect(r.percentage).toBe(63.33);
    expect(r.weightsFallback).toBe(false);
  });

  it("avaliador fora do mapa (sem entrada) também recebe o peso médio", () => {
    const r = consolidateAssignment({
      evaluations: [ev(100, { evaluatorId: "A" }), ev(0, { evaluatorId: "B" })],
      method: "weightedMean",
      weightByEvaluator: new Map([["A", 50]]),
      maxScore: 10,
    });
    expect(r.percentage).toBe(50);
    expect(r.entries.find((e) => e.evaluatorId === "B")?.weight).toBe(50);
  });

  it("peso 0 explícito exclui o avaliador da média", () => {
    const r = consolidateAssignment({
      evaluations: [ev(100, { evaluatorId: "A" }), ev(0, { evaluatorId: "B" })],
      method: "weightedMean",
      weightByEvaluator: new Map([["A", 50], ["B", 0]]),
      maxScore: 10,
    });
    expect(r.percentage).toBe(100);
    expect(r.entries.find((e) => e.evaluatorId === "B")?.weight).toBe(0);
  });

  it("ninguém com peso positivo ⇒ cai na média simples e sinaliza", () => {
    const r = consolidateAssignment({
      evaluations: [ev(100, { evaluatorId: "A" }), ev(50, { evaluatorId: "B" })],
      method: "weightedMean",
      weightByEvaluator: new Map([["A", 0], ["B", null]]),
      maxScore: 10,
    });
    expect(r.percentage).toBe(75);
    expect(r.effectiveMethod).toBe("simpleMean");
    expect(r.weightsFallback).toBe(true);
    expect(r.entries.map((e) => e.weight)).toEqual([1, 1]);
  });

  it("o peso de quem foi descartado não conta para o 'alguém tem peso'", () => {
    const r = consolidateAssignment({
      evaluations: [ev(100, { evaluatorId: "A", discarded: true }), ev(60, { evaluatorId: "B" })],
      method: "weightedMean",
      weightByEvaluator: new Map([["A", 90]]),
      maxScore: 10,
    });
    expect(r.weightsFallback).toBe(true);
    expect(r.percentage).toBe(60);
  });

  it("método simples ignora os pesos", () => {
    const r = consolidateAssignment({
      evaluations: [ev(100, { evaluatorId: "A" }), ev(0, { evaluatorId: "B" })],
      method: "simpleMean",
      weightByEvaluator: new Map([["A", 100], ["B", 1]]),
      maxScore: 10,
    });
    expect(r.percentage).toBe(50);
    expect(r.weightsFallback).toBe(false);
  });
});

describe("consolidateAssignment — outliers", () => {
  const base = () => [ev(80), ev(80), ev(80), ev(20)];

  it("sinaliza quem destoa ≥ limite (em pontos), com o desvio em pontos", () => {
    const evals = base();
    const r = consolidateAssignment({ evaluations: evals, method: "simpleMean", outlierThresholdPoints: 3, maxScore: 10 });
    // média = 65 ⇒ 80 desvia +1.5 pt; 20 desvia -4.5 pt
    expect(r.percentage).toBe(65);
    expect(r.outlierEvaluationIds).toEqual([evals[3].id]);
    expect(r.entries[3]).toMatchObject({ outlier: true, deviation: -4.5 });
    expect(r.entries[0]).toMatchObject({ outlier: false, deviation: 1.5 });
  });

  it("o limite é inclusivo (≥)", () => {
    const evals = base();
    const r = consolidateAssignment({ evaluations: evals, method: "simpleMean", outlierThresholdPoints: 1.5, maxScore: 10 });
    expect(r.outlierEvaluationIds).toHaveLength(4); // 3 × +1.5 e 1 × -4.5
  });

  it("o limite acompanha a escala do formulário (mesmos percentuais, outra escala)", () => {
    const evals = base();
    const r = consolidateAssignment({ evaluations: evals, method: "simpleMean", outlierThresholdPoints: 3, maxScore: 100 });
    // escala 100: -45 pts destoa, +15 também (≥3)
    expect(r.outlierEvaluationIds).toHaveLength(4);
    const r2 = consolidateAssignment({ evaluations: evals, method: "simpleMean", outlierThresholdPoints: 20, maxScore: 100 });
    expect(r2.outlierEvaluationIds).toEqual([evals[3].id]);
  });

  it("sem limite (ausente/0/negativo) ⇒ não sinaliza, mas o desvio é calculado", () => {
    for (const threshold of [undefined, null, 0, -1]) {
      const r = consolidateAssignment({ evaluations: base(), method: "simpleMean", outlierThresholdPoints: threshold, maxScore: 10 });
      expect(r.outlierEvaluationIds).toEqual([]);
      expect(r.entries[3].deviation).toBe(-4.5);
    }
  });

  it(`abaixo de ${MIN_EVALUATIONS_FOR_OUTLIER} avaliações concluídas ⇒ nada é sinalizado`, () => {
    const r = consolidateAssignment({ evaluations: [ev(100), ev(0)], method: "simpleMean", outlierThresholdPoints: 1, maxScore: 10 });
    expect(r.outlierEvaluationIds).toEqual([]);
  });

  it("descartada conta no mínimo e segue sinalizada (pode ser restaurada); a média a exclui", () => {
    const dropped = ev(0, { discarded: true });
    const r = consolidateAssignment({ evaluations: [ev(80), ev(80), dropped], method: "simpleMean", outlierThresholdPoints: 3, maxScore: 10 });
    expect(r.percentage).toBe(80);
    expect(r.entries.find((e) => e.evaluationId === dropped.id)).toMatchObject({ outlier: true, discarded: true, deviation: -8 });
  });

  it("desvio é da média consolidada (com pesos), não da média simples", () => {
    const r = consolidateAssignment({
      evaluations: [ev(100, { evaluatorId: "A" }), ev(0, { evaluatorId: "B" }), ev(50, { evaluatorId: "C" })],
      method: "weightedMean",
      weightByEvaluator: new Map([["A", 80], ["B", 10], ["C", 10]]),
      outlierThresholdPoints: 100,
      maxScore: 10,
    });
    expect(r.percentage).toBe(85);
    expect(r.entries.find((e) => e.evaluatorId === "B")?.deviation).toBe(-8.5);
  });
});

const form = (id: string, percentage: number | null, patch: Partial<FormScoreInput> = {}): FormScoreInput => ({
  formAssignmentId: `fa-${id}`,
  formId: `f-${id}`,
  relativeWeight: null,
  maxScore: 10,
  consolidation: {
    percentage,
    score: percentage === null ? null : (percentage / 100) * 10,
    method: "simpleMean",
    effectiveMethod: "simpleMean",
    weightsFallback: false,
    considered: percentage === null ? 0 : 2,
    discarded: 1,
    entries: [],
    outlierEvaluationIds: [],
  },
  ...patch,
});

describe("consolidateProject", () => {
  it("sem nenhum formulário com nota ⇒ tudo null (nunca 0)", () => {
    const r = consolidateProject([form("a", null), form("b", null)]);
    expect(r).toMatchObject({ finalPercentage: null, displayScore: null, perFormScores: [], evaluationsCount: 0 });
    expect(consolidateProject([])).toMatchObject({ finalPercentage: null, displayMaxScore: 10 });
  });

  it("sem pesos: formulários com nota têm partes iguais", () => {
    const r = consolidateProject([form("a", 80), form("b", 60), form("c", null)]);
    expect(r.finalPercentage).toBe(70);
    expect(r.displayScore).toBe(7);
    expect(r.perFormScores.map((p) => p.relativeWeight)).toEqual([50, 50]);
    expect(r.perFormScores.map((p) => p.formAssignmentId)).toEqual(["fa-a", "fa-b"]);
  });

  it("com pesos: renormaliza entre os formulários que TÊM nota", () => {
    // 60/40 cadastrados; o de 40 não tem nota ainda ⇒ o de 60 vale 100 %
    const r = consolidateProject([form("a", 90, { relativeWeight: 60 }), form("b", null, { relativeWeight: 40 })]);
    expect(r.finalPercentage).toBe(90);
    expect(r.perFormScores).toHaveLength(1);
    expect(r.perFormScores[0].relativeWeight).toBe(100);

    const both = consolidateProject([form("a", 90, { relativeWeight: 60 }), form("b", 40, { relativeWeight: 40 })]);
    expect(both.finalPercentage).toBe(70);
    expect(both.perFormScores.map((p) => p.relativeWeight)).toEqual([60, 40]);
  });

  it("peso ausente = 0 quando algum formulário tem peso (fora da soma, mas listado com 0)", () => {
    const r = consolidateProject([form("a", 100, { relativeWeight: 100 }), form("b", 0)]);
    expect(r.finalPercentage).toBe(100);
    expect(r.perFormScores.map((p) => p.relativeWeight)).toEqual([100, 0]);
  });

  it("propaga contagens e outliers; soma as avaliações consideradas", () => {
    const withOutlier = form("a", 80);
    withOutlier.consolidation.outlierEvaluationIds = ["x1"];
    const r = consolidateProject([withOutlier, form("b", 60)]);
    expect(r.evaluationsCount).toBe(4);
    expect(r.perFormScores[0]).toMatchObject({ outlierEvaluationIds: ["x1"], evaluationsCount: 2, discardedCount: 1 });
  });

  it("escala comum vira a escala de exibição; escalas diferentes ⇒ 10", () => {
    const same = consolidateProject([form("a", 80, { maxScore: 100 }), form("b", 60, { maxScore: 100 })]);
    expect(same.displayMaxScore).toBe(100);
    expect(same.displayScore).toBe(70);

    const mixed = consolidateProject([form("a", 80, { maxScore: 100 }), form("b", 60, { maxScore: 5 })]);
    expect(mixed.displayMaxScore).toBe(10);
    expect(mixed.displayScore).toBe(7);
  });

  it("a escala de exibição considera só os formulários COM nota", () => {
    expect(consolidateProject([form("a", 80, { maxScore: 20 }), form("b", null, { maxScore: 5 })]).displayMaxScore).toBe(20);
    expect(resolveDisplayMaxScore([])).toBe(10);
    expect(resolveDisplayMaxScore([5, 5, 5])).toBe(5);
  });

  it("com a escala do evento, todo projeto sai nela (mesmo com formulários em outra)", () => {
    const r = consolidateProject([form("a", 87, { maxScore: 10 })], 100);
    expect(r.displayMaxScore).toBe(100);
    expect(r.displayScore).toBe(87);
  });

  it("escala do evento: a configurada ganha; automática = comum dos formulários, senão 10", () => {
    expect(resolveEventDisplayMaxScore(100, [10, 10])).toBe(100);
    expect(resolveEventDisplayMaxScore(null, [100, 100])).toBe(100);
    expect(resolveEventDisplayMaxScore(null, [10, 100])).toBe(10);
    expect(resolveEventDisplayMaxScore(50, [])).toBe(10);
  });
});

describe("rankResults", () => {
  const item = (projectId: string, finalPercentage: number | null, name = projectId) => ({ projectId, finalPercentage, name });

  it("ordena do maior para o menor e numera 1..n", () => {
    const r = rankResults([item("b", 70), item("a", 90), item("c", 80)]);
    expect(r.map((x) => [x.item.projectId, x.rank, x.tied])).toEqual([["a", 1, false], ["c", 2, false], ["b", 3, false]]);
  });

  it("empate = mesma posição e a seguinte pula (1, 1, 3)", () => {
    const r = rankResults([item("a", 90), item("b", 90), item("c", 80), item("d", 80), item("e", 70)]);
    expect(r.map((x) => x.rank)).toEqual([1, 1, 3, 3, 5]);
    expect(r.map((x) => x.tied)).toEqual([true, true, true, true, false]);
  });

  it("empate é ordenado por nome (ordem estável) sem mudar a posição", () => {
    const r = rankResults([item("z", 90, "Zebra"), item("a", 90, "Abelha")]);
    expect(r.map((x) => x.item.name)).toEqual(["Abelha", "Zebra"]);
  });

  it("sem nota vai por último, sem posição; 0% é nota", () => {
    const r = rankResults([item("n", null), item("z", 0), item("a", 50)]);
    expect(r.map((x) => [x.item.projectId, x.rank])).toEqual([["a", 1], ["z", 2], ["n", null]]);
  });

  it("valor não numérico (NaN) nunca ganha posição", () => {
    const r = rankResults([item("bad", Number.NaN), item("a", 50)]);
    expect(r.map((x) => [x.item.projectId, x.rank])).toEqual([["a", 1], ["bad", null]]);
  });

  it("lista vazia e não muta a entrada", () => {
    expect(rankResults([])).toEqual([]);
    const input = [item("b", 10), item("a", 20)];
    rankResults(input);
    expect(input.map((x) => x.projectId)).toEqual(["b", "a"]);
  });
});
