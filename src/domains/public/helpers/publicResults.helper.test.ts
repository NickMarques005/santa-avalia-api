import { describe, expect, it } from "vitest";
import {
  buildPublicRanking,
  canSortPublicProjectsByGrade,
  isResultsPublic,
  mapPublicEvaluations,
  resolveEvaluationVisibility,
  toPublicProjectResult,
  type PublicEvaluationSource,
  type PublicRankingSource,
} from "./publicResults.helper";

const T0 = new Date("2026-10-10T12:00:00.000Z");

describe("isResultsPublic", () => {
  const published = { status: "completed", resultsPublishedAt: T0, rankFrozenAt: T0 };

  it("só com evento encerrado + congelado + publicado", () => {
    expect(isResultsPublic(published)).toBe(true);
    expect(isResultsPublic({ ...published, status: "in_progress" })).toBe(false);
    expect(isResultsPublic({ ...published, status: "cancelled" })).toBe(false);
    expect(isResultsPublic({ ...published, resultsPublishedAt: null })).toBe(false);
    expect(isResultsPublic({ ...published, rankFrozenAt: undefined })).toBe(false);
  });

  it("evento ausente ou sem dados nunca libera", () => {
    expect(isResultsPublic(null)).toBe(false);
    expect(isResultsPublic(undefined)).toBe(false);
    expect(isResultsPublic({})).toBe(false);
  });
});

describe("canSortPublicProjectsByGrade", () => {
  it("lista global (sem evento) nunca ordena por nota; lista de um evento só se publicado", () => {
    expect(canSortPublicProjectsByGrade()).toBe(false);
    expect(canSortPublicProjectsByGrade(null)).toBe(false);
    expect(canSortPublicProjectsByGrade({ status: "completed", resultsPublishedAt: T0, rankFrozenAt: T0 })).toBe(true);
    expect(canSortPublicProjectsByGrade({ status: "completed", rankFrozenAt: T0 })).toBe(false);
  });
});

describe("toPublicProjectResult", () => {
  it("arredonda a nota em 2 casas e mantém contagem e escala", () => {
    expect(toPublicProjectResult({ displayScore: 8.7549, displayMaxScore: 10, evaluationsCount: 5 })).toEqual({
      avgGrade: 8.75,
      evaluationsCount: 5,
      maxScore: 10,
    });
  });

  it("projeto sem nota: avgGrade null (nunca 0), contagem preservada", () => {
    expect(toPublicProjectResult({ displayScore: null, displayMaxScore: 100, evaluationsCount: 0 })).toEqual({
      avgGrade: null,
      evaluationsCount: 0,
      maxScore: 100,
    });
  });
});

describe("buildPublicRanking", () => {
  const result = (projectId: string, pct: number | null, over: Partial<PublicRankingSource> = {}): PublicRankingSource => ({
    projectId,
    finalPercentage: pct,
    displayScore: pct === null ? null : pct / 10,
    displayMaxScore: 10,
    evaluationsCount: 3,
    ...over,
  });
  const project = (name: string) => ({ slug: `${name.toLowerCase()}-aaaa1111`, name, avatarUrl: null });
  const projects = new Map([
    ["a", project("Alfa")],
    ["b", project("Beta")],
    ["c", project("Gama")],
    ["d", project("Delta")],
  ]);

  it("ordena do maior para o menor; empate divide a posição (1, 1, 3)", () => {
    const ranking = buildPublicRanking([result("a", 80), result("b", 90), result("c", 90), result("d", 70)], projects, 10);
    expect(ranking.map((r) => [r.name, r.rank])).toEqual([
      ["Beta", 1],
      ["Gama", 1],
      ["Alfa", 3],
      ["Delta", 4],
    ]);
    expect(ranking[0]).toMatchObject({ avgGrade: 9, evaluationsCount: 3, maxScore: 10, slug: "beta-aaaa1111" });
  });

  it("projeto sem nota e projeto não público ficam de fora", () => {
    const ranking = buildPublicRanking([result("a", 80), result("b", null), result("zzz", 99)], projects, 10);
    expect(ranking.map((r) => r.id)).toEqual(["a"]);
  });

  it("respeita o limite", () => {
    const ranking = buildPublicRanking([result("a", 80), result("b", 90), result("c", 70)], projects, 2);
    expect(ranking.map((r) => r.id)).toEqual(["b", "a"]);
  });

  it("sem resultados ⇒ vazio", () => {
    expect(buildPublicRanking([], projects, 10)).toEqual([]);
  });
});

describe("resolveEvaluationVisibility", () => {
  const base = {
    resultsFinal: true,
    resultsPublic: true,
    feedbackVisibleToPublic: false,
    anonymous: false,
    audience: "public" as const,
  };
  const unpublished = { ...base, resultsPublic: false };

  it("evento não terminado: nada sai para ninguém, nem para a gestão", () => {
    for (const audience of ["public", "author", "manager"] as const) {
      const v = resolveEvaluationVisibility({ ...base, resultsFinal: false, resultsPublic: false, feedbackVisibleToPublic: true, audience });
      expect(v).toMatchObject({ showResults: false, showEvaluations: false });
      expect(v.access).toMatchObject({ state: "event_not_finished", preview: false });
    }
  });

  it("terminado e não publicado: público e autor bloqueados; gestão vê em prévia", () => {
    expect(resolveEvaluationVisibility({ ...unpublished, feedbackVisibleToPublic: true }).access.state).toBe("results_unpublished");
    expect(resolveEvaluationVisibility({ ...unpublished, audience: "author" }).showEvaluations).toBe(false);
    const manager = resolveEvaluationVisibility({ ...unpublished, audience: "manager" });
    expect(manager).toMatchObject({ showResults: true, showEvaluations: true });
    expect(manager.access).toMatchObject({ state: "visible", preview: true, audience: "manager" });
  });

  it("publicado: aberto pela flag OU para autor/gestão; senão só autores", () => {
    expect(resolveEvaluationVisibility(base)).toMatchObject({ showResults: true, showEvaluations: false });
    expect(resolveEvaluationVisibility(base).access.state).toBe("authors_only");
    expect(resolveEvaluationVisibility({ ...base, feedbackVisibleToPublic: true }).showEvaluations).toBe(true);
    expect(resolveEvaluationVisibility({ ...base, audience: "author" }).showEvaluations).toBe(true);
    const manager = resolveEvaluationVisibility({ ...base, audience: "manager" });
    expect(manager.showEvaluations).toBe(true);
    expect(manager.access.preview).toBe(false);
  });

  it("anonimato esconde o avaliador do público e do autor, não da gestão; comentário oculto só para a gestão", () => {
    expect(resolveEvaluationVisibility({ ...base, anonymous: true, audience: "author" })).toMatchObject({ showEvaluator: false, showHiddenFeedback: false });
    expect(resolveEvaluationVisibility({ ...base, anonymous: true, feedbackVisibleToPublic: true })).toMatchObject({ showEvaluator: false });
    expect(resolveEvaluationVisibility({ ...base, anonymous: true, audience: "manager" })).toMatchObject({ showEvaluator: true, showHiddenFeedback: true });
  });
});

describe("mapPublicEvaluations", () => {
  const row = (id: string, over: Partial<PublicEvaluationSource> = {}): PublicEvaluationSource => ({
    id,
    evaluatorId: `ev-${id}`,
    formAssignmentId: "f1",
    finalPercentage: 80,
    generalFeedback: "Muito bom",
    updatedAt: new Date(`2026-10-0${id}T10:00:00.000Z`),
    ...over,
  });
  const evaluators = new Map([
    ["ev-1", { name: "Profa. Lia", avatarUrl: "https://cdn/lia.jpg" }],
    ["ev-2", { name: "Prof. Rui", avatarUrl: null }],
  ]);
  const open = { showEvaluations: true, showEvaluator: true };

  it("fechado ⇒ lista vazia, mesmo com dados", () => {
    expect(mapPublicEvaluations({ rows: [row("1")], evaluators, maxScore: 10, visibility: { showEvaluations: false, showEvaluator: true } })).toEqual([]);
  });

  it("reescala a nota para a escala do evento, tira espaços do comentário e ordena do mais novo para o mais antigo", () => {
    const result = mapPublicEvaluations({
      rows: [row("1", { finalPercentage: 87.5, generalFeedback: "  Ótimo trabalho  " }), row("2", { finalPercentage: 60 })],
      evaluators,
      maxScore: 10,
      visibility: open,
    });
    expect(result.map((r) => r.id)).toEqual(["2", "1"]);
    expect(result[1]).toMatchObject({ evaluatorName: "Profa. Lia", finalGrade: 8.75, generalFeedback: "Ótimo trabalho", feedbackHidden: false });
    expect(result[0].finalGrade).toBe(6);
  });

  it("comentário escondido: some para quem não é gestão (sem nota e sem comentário a avaliação sai); gestão vê com selo", () => {
    const rows = [row("1", { publicFeedbackHidden: true }), row("2", { finalPercentage: null, publicFeedbackHidden: true })];
    const pub = mapPublicEvaluations({ rows, evaluators, maxScore: 10, visibility: open });
    expect(pub).toHaveLength(1);
    expect(pub[0]).toMatchObject({ id: "1", generalFeedback: null, feedbackHidden: false });
    const managed = mapPublicEvaluations({ rows, evaluators, maxScore: 10, visibility: { ...open, showHiddenFeedback: true } });
    expect(managed.map((e) => [e.id, e.generalFeedback, e.feedbackHidden])).toEqual([
      ["2", "Muito bom", true],
      ["1", "Muito bom", true],
    ]);
  });

  it("anônimo ⇒ nome e avatar null", () => {
    const [evaluation] = mapPublicEvaluations({
      rows: [row("1")],
      evaluators,
      maxScore: 10,
      visibility: { showEvaluations: true, showEvaluator: false },
    });
    expect(evaluation.evaluatorName).toBeNull();
    expect(evaluation.evaluatorAvatarUrl).toBeNull();
  });

  it("avaliação sem nota e sem comentário não tem o que mostrar; só comentário ou só nota entram", () => {
    const result = mapPublicEvaluations({
      rows: [
        row("1", { finalPercentage: null, generalFeedback: "   " }),
        row("2", { finalPercentage: null, generalFeedback: "Só texto" }),
        row("3", { finalPercentage: 50, generalFeedback: null, evaluatorId: "ev-3" }),
      ],
      evaluators,
      maxScore: 10,
      visibility: open,
    });
    expect(result.map((r) => r.id)).toEqual(["3", "2"]);
    expect(result.find((r) => r.id === "2")).toMatchObject({ finalGrade: null, generalFeedback: "Só texto" });
    expect(result.find((r) => r.id === "3")).toMatchObject({ finalGrade: 5, generalFeedback: null, evaluatorName: null });
  });

  it("nunca expõe respostas, ids de avaliador ou motivo de descarte", () => {
    const json = JSON.stringify(
      mapPublicEvaluations({
        rows: [{ ...row("1"), answers: [{ q: 1 }], discardReason: "segredo" } as PublicEvaluationSource],
        evaluators,
        maxScore: 10,
        visibility: open,
      }),
    );
    expect(json).not.toContain("answers");
    expect(json).not.toContain("segredo");
    expect(json).not.toContain("ev-1");
  });
});
