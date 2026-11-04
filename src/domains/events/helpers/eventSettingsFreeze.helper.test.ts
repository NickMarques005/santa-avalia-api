import { describe, expect, it } from "vitest";
import { findFrozenSettingsChanges } from "./eventSettingsFreeze.helper";

const current = {
  registration: { enabled: true, requireApproval: false },
  submissions: { deadline: null },
  evaluation: { anonymous: false, sessionMode: "free", consolidationMethod: "simpleMean" },
  display: { showProjects: true },
};

describe("findFrozenSettingsChanges", () => {
  it("não acusa nada quando o payload só reenvia os valores atuais", () => {
    expect(
      findFrozenSettingsChanges(current, { registration: { enabled: true }, evaluation: { sessionMode: "free" } }),
    ).toEqual([]);
  });

  it("acusa o grupo congelado que realmente muda", () => {
    expect(findFrozenSettingsChanges(current, { registration: { enabled: false } })).toEqual(["registration"]);
  });

  it("acusa a chave de avaliação que define a nota", () => {
    expect(findFrozenSettingsChanges(current, { evaluation: { consolidationMethod: "weightedMean" } })).toEqual([
      "evaluation.consolidationMethod",
    ]);
  });

  it("reenviar o padrão/`null` contra o 'nunca definido' não conta como mudança", () => {
    const untouched = { evaluation: { anonymous: false } };
    expect(
      findFrozenSettingsChanges(untouched, { evaluation: { consolidationMethod: "simpleMean", outlierThresholdPoints: null } }),
    ).toEqual([]);
    expect(findFrozenSettingsChanges(untouched, { evaluation: { outlierThresholdPoints: 2 } })).toEqual([
      "evaluation.outlierThresholdPoints",
    ]);
    expect(
      findFrozenSettingsChanges({ evaluation: { outlierThresholdPoints: 2 } }, { evaluation: { outlierThresholdPoints: null } }),
    ).toEqual(["evaluation.outlierThresholdPoints"]);
  });

  it("o prazo de edição dos projetos (submissions) não congela", () => {
    expect(
      findFrozenSettingsChanges(current, { submissions: { deadline: "2099-01-10", allowEditsAfterDeadline: true } }),
    ).toEqual([]);
  });

  it("deixa livre o resultado visível ao avaliador (ajuste pós-evento)", () => {
    expect(findFrozenSettingsChanges(current, { evaluation: { resultsVisibleToEvaluators: true } })).toEqual([]);
  });

  it("deixa livres anonimato, exibição pública e demais grupos", () => {
    expect(
      findFrozenSettingsChanges(current, {
        evaluation: { anonymous: true, feedbackVisibleToPublic: true },
        display: { showProjects: false },
        feedback: { enabled: true },
      }),
    ).toEqual([]);
  });
});
