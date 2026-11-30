import { describe, expect, it } from "vitest";
import { getProjectAttentionReasons, getProjectIdsWithoutAttention } from "./projectAttention.helper";

const codes = (issues: Parameters<typeof getProjectAttentionReasons>[0]) =>
  getProjectAttentionReasons(issues).map((r) => r.code);

describe("getProjectAttentionReasons", () => {
  it("sem vínculo: só no-form", () => {
    expect(codes(undefined)).toEqual(["no-form"]);
  });

  it("vínculos sem pendência: nenhum motivo", () => {
    expect(codes({ unpublishedForms: 0, restrictedWithoutEvaluators: 0 })).toEqual([]);
  });

  it("acumula form não publicado e restrito sem avaliador", () => {
    expect(codes({ unpublishedForms: 2, restrictedWithoutEvaluators: 1 })).toEqual([
      "unpublished-form",
      "restricted-no-evaluator",
    ]);
    expect(getProjectAttentionReasons({ unpublishedForms: 2, restrictedWithoutEvaluators: 0 })[0].message).toBe(
      "2 formulários vinculados ainda não publicados.",
    );
  });
});

describe("getProjectIdsWithoutAttention", () => {
  it("devolve só os projetos com vínculo e sem pendência", () => {
    const map = new Map([
      ["ok", { unpublishedForms: 0, restrictedWithoutEvaluators: 0 }],
      ["draft", { unpublishedForms: 1, restrictedWithoutEvaluators: 0 }],
      ["noEval", { unpublishedForms: 0, restrictedWithoutEvaluators: 1 }],
    ]);
    expect(getProjectIdsWithoutAttention(map)).toEqual(["ok"]);
  });
});
