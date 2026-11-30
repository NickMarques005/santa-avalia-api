import { describe, expect, it } from "vitest";
import type { EventResultItemDto } from "@domains/evaluations/dtos/consolidation.dto";
import {
  buildEvaluatorEngagement,
  buildPostEventParticipation,
  buildScoreDistribution,
  buildPostEventProjectRows,
  pagePostEventProjects,
  resolveResultVisibility,
  summarizePostEventResult,
} from "./eventPostEvent.helper";

const item = (patch: Partial<EventResultItemDto>): EventResultItemDto => ({
  projectId: "p",
  projectName: "P",
  projectImage: null,
  rank: null,
  tied: false,
  finalPercentage: null,
  displayScore: null,
  displayMaxScore: 10,
  evaluationsCount: 0,
  formsCount: 0,
  outlierCount: 0,
  computedAt: null,
  revised: false,
  revision: 0,
  revisedAt: null,
  closingDisplayScore: null,
  ...patch,
});

const items = [
  item({ projectId: "a", projectName: "Atlas", rank: 2, displayScore: 8 }),
  item({ projectId: "b", projectName: "Brisa", rank: 1, displayScore: 9.5, revised: true }),
  item({ projectId: "c", projectName: "Cais", rank: 3, displayScore: 7, outlierCount: 1 }),
  item({ projectId: "d", projectName: "Duna", rank: 4, displayScore: 6 }),
  item({ projectId: "e", projectName: "Eco" }),
];
const results = { items, summary: { totalProjects: 5, rankedCount: 4, unrankedCount: 1, revisedCount: 1 }, resultsPublishedAt: null };

describe("resolveResultVisibility", () => {
  it("gestão vê tudo; demais só depois da divulgação", () => {
    expect(resolveResultVisibility(true, null)).toBe("full");
    expect(resolveResultVisibility(false, "2026-10-12T00:00:00.000Z")).toBe("published");
    expect(resolveResultVisibility(false, null)).toBe("hidden");
  });
});

describe("summarizePostEventResult", () => {
  it("média dos projetos com nota e pódio até a 3ª posição", () => {
    const summary = summarizePostEventResult(results, "full");
    expect(summary.average).toBe(7.63);
    expect(summary.podium.map((p) => p.projectId)).toEqual(["b", "a", "c"]);
  });

  it("hidden não expõe nota nem pódio", () => {
    const summary = summarizePostEventResult(results, "hidden");
    expect(summary.average).toBeNull();
    expect(summary.podium).toEqual([]);
    expect(summary.rankedCount).toBe(4);
  });
});

describe("buildPostEventProjectRows", () => {
  const statusRows = [
    { projectId: "a", status: "completed" as const, count: 2 },
    { projectId: "b", status: "completed" as const, count: 1 },
    { projectId: "b", status: "not_evaluated" as const, count: 1 },
  ];

  it("cobertura, nota e sinalizações para a gestão", () => {
    const rows = buildPostEventProjectRows(items, statusRows, true);
    const byId = new Map(rows.map((row) => [row.projectId, row]));
    expect(byId.get("a")).toMatchObject({ coverage: "complete", completedEvaluations: 2, totalEvaluations: 2, score: 8 });
    expect(byId.get("b")).toMatchObject({ coverage: "partial", flags: ["revised"] });
    expect(byId.get("c")).toMatchObject({ coverage: "none", flags: ["outlier"] });
    expect(byId.get("e")?.flags).toEqual(["unrated"]);
  });

  it("sem acesso ao resultado: só cobertura", () => {
    const row = buildPostEventProjectRows(items, statusRows, false).find((r) => r.projectId === "b");
    expect(row).toMatchObject({ score: null, rank: null, flags: [], coverage: "partial" });
  });

  it("grupo não compareceu é avaliação realizada: não deixa a cobertura parcial", () => {
    const rows = buildPostEventProjectRows(
      items,
      [
        { projectId: "a", status: "completed", count: 1 },
        { projectId: "a", status: "no_show", count: 1 },
        { projectId: "d", status: "no_show", count: 2 },
      ],
      true,
    );
    const byId = new Map(rows.map((row) => [row.projectId, row]));
    expect(byId.get("a")).toMatchObject({ coverage: "complete", completedEvaluations: 2, totalEvaluations: 2 });
    expect(byId.get("d")).toMatchObject({ coverage: "complete", completedEvaluations: 2 });
  });
});

describe("pagePostEventProjects", () => {
  it("busca sem acento, filtro por cobertura e contagem do evento inteiro", () => {
    const rows = buildPostEventProjectRows(items, [{ projectId: "a", status: "completed", count: 1 }], true);
    const page = pagePostEventProjects(rows, { search: "ATLÁS", page: 1, pageSize: 10 }, true);
    expect(page.items.map((r) => r.projectId)).toEqual(["a"]);
    expect(page.coverageCounts).toEqual({ complete: 1, partial: 0, none: 4 });
    expect(pagePostEventProjects(rows, { coverage: "none", page: 2, pageSize: 3 }, true).items).toHaveLength(1);
  });

  it("ordena por colocação nos dois sentidos com sem-nota no fim; sem visão cai pra nome", () => {
    const rows = buildPostEventProjectRows(items, [], true);
    const ranks = (sort: "rank" | "rankDesc") =>
      pagePostEventProjects(rows, { sort, page: 1, pageSize: 10 }, true).items.map((r) => r.rank);
    const asc = ranks("rank");
    const desc = ranks("rankDesc");
    expect(asc.at(-1)).toBeNull();
    expect(desc.at(-1)).toBeNull();
    const ranked = asc.filter((r): r is number => r != null);
    expect(ranked).toEqual([...ranked].sort((x, y) => x - y));
    expect(desc.filter((r) => r != null)).toEqual([...ranked].reverse());

    const hidden = buildPostEventProjectRows(items, [], false);
    const names = pagePostEventProjects(hidden, { sort: "rank", page: 1, pageSize: 10 }, false).items.map((r) => r.projectName);
    expect(names).toEqual([...names].sort((x, y) => x.localeCompare(y, "pt-BR")));
  });
});

describe("buildPostEventParticipation", () => {
  it("null sem avaliações; concluídas primeiro com a nota do próprio avaliador", () => {
    expect(buildPostEventParticipation([], new Map(), new Map())).toBeNull();
    const participation = buildPostEventParticipation(
      [
        { evaluationId: "1", projectId: "b", formId: "f", status: "not_evaluated", grade: null },
        { evaluationId: "2", projectId: "a", formId: "f", status: "completed", grade: 8.666 },
      ],
      new Map([
        ["a", { name: "Atlas", disciplineName: "Civil" }],
        ["b", { name: "Brisa", disciplineName: null }],
      ]),
      new Map([["f", 10]]),
    );
    expect(participation).toMatchObject({ total: 2, completed: 1, notCompleted: 1 });
    expect(participation?.items[0]).toMatchObject({ evaluationId: "2", grade: 8.67, maxScore: 10, disciplineName: "Civil" });
  });

  it("grupo não compareceu conta como realizada, sem nota; só não avaliada fica pendente", () => {
    const participation = buildPostEventParticipation(
      [
        { evaluationId: "1", projectId: "a", formId: "f", status: "no_show", grade: null },
        { evaluationId: "2", projectId: "b", formId: "f", status: "completed", grade: 7 },
        { evaluationId: "3", projectId: "c", formId: "f", status: "not_evaluated", grade: null },
      ],
      new Map([
        ["a", { name: "Atlas", disciplineName: null }],
        ["b", { name: "Brisa", disciplineName: null }],
        ["c", { name: "Cais", disciplineName: null }],
      ]),
      new Map([["f", 10]]),
    );
    expect(participation).toMatchObject({ total: 3, completed: 2, notCompleted: 1 });
    expect(participation?.items.find((i) => i.evaluationId === "1")?.grade).toBeNull();
  });

  it("só é sem pontuação quando o form não gera nota e não há nota gravada", () => {
    const participation = buildPostEventParticipation(
      [
        { evaluationId: "1", projectId: "a", formId: "scored", status: "completed", grade: 7 },
        { evaluationId: "2", projectId: "a", formId: "collect", status: "completed", grade: null },
        { evaluationId: "3", projectId: "a", formId: "collect", status: "completed", grade: 6 },
        { evaluationId: "4", projectId: "a", formId: "manual", status: "not_evaluated", grade: null },
      ],
      new Map([["a", { name: "Atlas", disciplineName: null }]]),
      new Map(),
      new Set(["collect"]),
    );
    const byId = new Map(participation?.items.map((item) => [item.evaluationId, item]));
    expect(byId.get("1")).toMatchObject({ graded: true, grade: 7 });
    expect(byId.get("2")).toMatchObject({ graded: false, grade: null });
    expect(byId.get("3")).toMatchObject({ graded: true, grade: 6 });
    expect(byId.get("4")).toMatchObject({ graded: true, grade: null });
  });
});

describe("buildScoreDistribution", () => {
  it("agrupa em 10 faixas e põe a nota máxima na última", () => {
    expect(buildScoreDistribution([0, 0.5, 5, 9.99, 10], 10)).toEqual([2, 0, 0, 0, 0, 1, 0, 0, 0, 2]);
  });

  it("vazio sem notas", () => {
    expect(buildScoreDistribution([], 10)).toEqual([]);
  });
});

describe("buildEvaluatorEngagement", () => {
  it("resolve nomes, conta ativos e ordena pela menor % concluída", () => {
    const engagement = buildEvaluatorEngagement(
      [
        { key: "u1", memberId: "u1", externalName: null, total: 4, completed: 4 },
        { key: "u2", memberId: "u2", externalName: null, total: 4, completed: 0 },
        { key: "external:i1", memberId: null, externalName: "Convidada", total: 2, completed: 1 },
      ],
      new Map([
        ["u1", { name: "Bruno", avatar: "b.png" }],
        ["u2", { name: "Ana", avatar: "" }],
      ]),
    );
    expect(engagement).toMatchObject({ total: 3, active: 2 });
    expect(engagement.evaluators.map((item) => item.name)).toEqual(["Ana", "Convidada", "Bruno"]);
    expect(engagement.evaluators[0]).toMatchObject({ avatarUrl: null, external: false });
    expect(engagement.evaluators[1]).toMatchObject({ external: true, completed: 1, total: 2 });
  });
});
