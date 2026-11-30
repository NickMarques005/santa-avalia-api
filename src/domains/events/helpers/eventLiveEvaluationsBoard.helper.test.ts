import { describe, expect, it } from "vitest";
import { EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";
import {
  LiveEvaluationGroup,
  LiveEvaluationSummary,
  LiveEvaluatorRow,
  LiveFormAssignmentGroup,
  LiveProjectGroup,
  LiveTemporalState,
} from "../dtos/eventLiveEvaluations.dto";
import { LIVE_EVALUATIONS_PAGE_SIZE, LiveEvaluationsQueryDto } from "../dtos/eventLiveEvaluationsBoard.dto";
import {
  buildLiveBoardFacets,
  buildLiveEvaluationsPage,
  countLiveBoardSlots,
  filterLiveBoardGroups,
  paginateLiveBoardGroups,
  toLiveBoardGroups,
} from "./eventLiveEvaluationsBoard.helper";

const NOW = new Date("2026-10-10T12:00:00.000Z");
const at = (offsetH: number) => new Date(NOW.getTime() + offsetH * 3_600_000).toISOString();

const summary = (formAssignmentId: string, evaluatorId: string, status: EvaluationStatus): LiveEvaluationSummary => ({
  id: `eval-${formAssignmentId}-${evaluatorId}`,
  contextType: "event",
  eventId: "ev1",
  formId: "form",
  projectId: "p",
  formAssignmentId,
  evaluatorId,
  status,
  scheduledAt: null,
  lockedAt: null,
  lockedById: null,
  startedLate: false,
  createdAt: null,
  updatedAt: null,
});

type RowSpec = [userId: string, status: EvaluationStatus];

const assignment = (id: string, formName: string, rows: RowSpec[]): LiveFormAssignmentGroup => {
  const evaluators: LiveEvaluatorRow[] = rows.map(([userId, status]) => ({
    evaluator: { userId, name: `Avaliador ${userId}`, role: "evaluator", scheduledAt: null },
    evaluation: summary(id, userId, status),
  }));
  return {
    formAssignment: {
      id,
      formId: "form",
      projectId: "p",
      eventId: "ev1",
      gradedEvaluators: evaluators.map((row) => row.evaluator),
      accessMode: "restricted",
      restrictedToSessionPeriod: true,
      relativeWeight: null,
      createdAt: null,
    },
    formName,
    evaluators,
    aggregateStatus: "scheduled",
  };
};

const project = (
  id: string,
  name: string,
  formAssignments: LiveFormAssignmentGroup[],
  disciplineIds: string[] = [],
): LiveProjectGroup => ({
  projectId: id,
  projectName: name,
  projectImageUrl: null,
  projectDescription: null,
  groupMembers: [],
  disciplines: disciplineIds.map((disciplineId) => ({ id: disciplineId, name: `Disciplina ${disciplineId}` })),
  formAssignments,
});

const group = (
  id: string,
  temporalState: LiveTemporalState,
  startH: number,
  endH: number,
  projects: LiveProjectGroup[],
  extra: Partial<LiveEvaluationGroup> = {},
): LiveEvaluationGroup => ({
  occurrence: { id, eventId: "ev1", startsAt: at(startH), endsAt: at(endH), meta: { title: `Sessão ${id}` } },
  temporalState,
  projects,
  isUnassigned: false,
  ...extra,
});

const unassigned = (projects: LiveProjectGroup[]): LiveEvaluationGroup =>
  group("unassigned", "active", -100, 100, projects, { isUnassigned: true });

/** 3 sessões fora de ordem + o bucket sem sessão: 2+4+2+1 = 9 avaliações. */
const fixture = (): LiveEvaluationGroup[] => [
  group("s-ended", "ended", -5, -3, [
    project("p-z", "Zebra", [assignment("fa-z", "Form Z", [["u1", "completed"], ["u2", "overdue"]])]),
  ]),
  group("s-active", "active", -1, 1, [
    project("p-b", "Beta", [assignment("fa-b1", "Rubrica", [["u1", "in_progress"], ["u2", "available"], ["u3", "completed"]])]),
    project("p-a", "Alfa", [assignment("fa-a1", "Rubrica", [["u1", "available"]])]),
  ]),
  group("s-future", "future", 2, 4, [project("p-c", "Gama", [assignment("fa-c", "Rubrica", [["u1", "scheduled"], ["u2", "scheduled"]])])]),
  unassigned([project("p-u", "Livre", [assignment("fa-u", "Rubrica", [["u1", "not_evaluated"]])])]),
];

describe("toLiveBoardGroups — ordem global", () => {
  it("ordena seções (em andamento → próximas → encerradas → sem sessão) e projetos por nome", () => {
    const ordered = toLiveBoardGroups(fixture());
    expect(ordered.map((g) => g.section)).toEqual(["active", "future", "ended", "unassigned"]);
    expect(ordered[0].projects.map((p) => p.projectName)).toEqual(["Alfa", "Beta"]);
  });

  it("encerradas: a que terminou por último vem primeiro", () => {
    const ordered = toLiveBoardGroups([
      group("old", "ended", -10, -8, [project("p1", "A", [assignment("f1", "F", [["u1", "completed"]])])]),
      group("recent", "ended", -5, -3, [project("p2", "B", [assignment("f2", "F", [["u1", "completed"]])])]),
    ]);
    expect(ordered.map((g) => g.occurrence.id)).toEqual(["recent", "old"]);
  });

  it("calcula o summary do conjunto inteiro em vínculo, projeto e sessão", () => {
    const [active] = toLiveBoardGroups(fixture());
    const beta = active.projects.find((p) => p.projectId === "p-b")!;
    expect(beta.summary).toEqual({ total: 3, completed: 1, noGrade: 0, overdue: 0, inProgress: 1 });
    expect(active.summary).toEqual({ total: 4, completed: 1, noGrade: 0, overdue: 0, inProgress: 1 });
  });
});

describe("paginateLiveBoardGroups", () => {
  const ordered = () => toLiveBoardGroups(fixture());

  it("conta uma posição por avaliação", () => {
    expect(countLiveBoardSlots(ordered())).toBe(9);
  });

  it("vínculo sem avaliador ocupa 1 posição (não some da paginação)", () => {
    const groups = toLiveBoardGroups([group("s", "active", -1, 1, [project("p", "P", [assignment("fa", "F", [])])])]);
    expect(countLiveBoardSlots(groups)).toBe(1);
    expect(groups[0].projects[0].summary.total).toBe(1);
    expect(paginateLiveBoardGroups(groups, 1, 50)[0].projects[0].formAssignments[0].evaluators).toEqual([]);
  });

  it("a fatia corta no meio de um vínculo e mantém os totais do conjunto inteiro", () => {
    // ordem plana: Alfa(1) · Beta(3) · ... → página de 2 = Alfa + 1ª linha de Beta
    const [page1] = paginateLiveBoardGroups(ordered(), 1, 2);
    expect(page1.projects.map((p) => p.projectName)).toEqual(["Alfa", "Beta"]);
    const beta = page1.projects[1];
    expect(beta.formAssignments[0].evaluators).toHaveLength(1);
    expect(beta.summary.total).toBe(3);
    expect(beta.formAssignments[0].summary.total).toBe(3);
    expect(page1.summary.total).toBe(4);
  });

  it("formAssignmentCount é do projeto inteiro, mesmo quando a fatia traz só um vínculo", () => {
    const groups = toLiveBoardGroups([
      group("s", "active", -1, 1, [
        project("p", "P", [assignment("fa1", "F1", [["u1", "completed"]]), assignment("fa2", "F2", [["u1", "available"]])]),
      ]),
    ]);
    const [page1] = paginateLiveBoardGroups(groups, 1, 1);
    expect(page1.projects[0].formAssignments).toHaveLength(1);
    expect(page1.projects[0].formAssignmentCount).toBe(2);
  });

  it("a página seguinte continua do mesmo vínculo, sem repetir nem pular linhas", () => {
    const all = ordered();
    const seen: string[] = [];
    for (let page = 1; page <= 5; page += 1) {
      paginateLiveBoardGroups(all, page, 3).forEach((g) =>
        g.projects.forEach((p) =>
          p.formAssignments.forEach((fa) => fa.evaluators.forEach((row) => seen.push(`${g.occurrence.id}/${fa.formAssignment.id}/${row.evaluator.userId}`))),
        ),
      );
    }
    expect(seen).toHaveLength(9);
    expect(new Set(seen).size).toBe(9);
  });

  it("página além do fim vem vazia", () => {
    expect(paginateLiveBoardGroups(ordered(), 3, 50)).toEqual([]);
  });
});

describe("filterLiveBoardGroups", () => {
  it("busca ignora acento e maiúscula e vale para sessão, projeto, formulário e avaliador", () => {
    const groups = [
      group("s1", "active", -1, 1, [
        project("p1", "Horta Hidropônica", [assignment("f1", "Avaliação Técnica", [["u1", "available"]])]),
        project("p2", "Robô", [assignment("f2", "Rubrica", [["u9", "available"]])]),
      ]),
    ];
    const names = (search: string) => filterLiveBoardGroups(groups, { search }).flatMap((g) => g.projects.map((p) => p.projectName));
    expect(names("HIDROPONICA")).toEqual(["Horta Hidropônica"]);
    expect(names("avaliacao tecnica")).toEqual(["Horta Hidropônica"]);
    expect(names("avaliador u9")).toEqual(["Robô"]);
    expect(names("sessao s1")).toEqual(["Horta Hidropônica", "Robô"]);
    expect(names("inexistente")).toEqual([]);
  });

  it.each([
    ["open", ["fa-b1", "fa-a1", "fa-c", "fa-z"]],
    ["overdue", ["fa-z"]],
    ["completed", ["fa-b1", "fa-z"]],
    ["notDone", ["fa-u"]],
  ] as const)("status %s mantém o vínculo se algum avaliador tem o status", (status, expected) => {
    const ids = filterLiveBoardGroups(fixture(), { status })
      .flatMap((g) => g.projects.flatMap((p) => p.formAssignments.map((fa) => fa.formAssignment.id)))
      .sort();
    expect(ids).toEqual([...expected].sort());
  });

  it("filtra por sessão, inclusive o bucket sem sessão", () => {
    expect(filterLiveBoardGroups(fixture(), { sessionIds: ["s-future"] }).map((g) => g.occurrence.id)).toEqual(["s-future"]);
    expect(filterLiveBoardGroups(fixture(), { sessionIds: ["unassigned"] }).map((g) => g.isUnassigned)).toEqual([true]);
  });

  it("filtra por projeto em todas as sessões e remove as que ficam vazias", () => {
    const all = filterLiveBoardGroups(fixture(), {});
    const projectId = all[0].projects[0].projectId;
    const expected = all.filter((g) => g.projects.some((p) => p.projectId === projectId)).length;
    const filtered = filterLiveBoardGroups(fixture(), { projectIds: [projectId] });
    expect(filtered).toHaveLength(expected);
    expect(filtered.flatMap((g) => g.projects.map((p) => p.projectId)).every((id) => id === projectId)).toBe(true);
    expect(filterLiveBoardGroups(fixture(), { projectIds: ["inexistente"] })).toEqual([]);
  });

  it("filtra por avaliação: sobra só a linha do avaliador dono dela", () => {
    const rows = filterLiveBoardGroups(fixture(), {}).flatMap((g) => g.projects.flatMap((p) => p.formAssignments.flatMap((fa) => fa.evaluators)));
    const evaluationId = rows.find((row) => row.evaluation)!.evaluation!.id;
    const filtered = filterLiveBoardGroups(fixture(), { evaluationId });
    const left = filtered.flatMap((g) => g.projects.flatMap((p) => p.formAssignments.flatMap((fa) => fa.evaluators)));
    expect(left.map((row) => row.evaluation?.id)).toEqual([evaluationId]);
    expect(filterLiveBoardGroups(fixture(), { evaluationId: "inexistente" })).toEqual([]);
  });

  it("filtra por disciplina e remove sessão que fica vazia", () => {
    const groups = [
      group("s1", "active", -1, 1, [project("p1", "A", [assignment("f1", "F", [["u1", "available"]])], ["d1"])]),
      group("s2", "future", 2, 3, [project("p2", "B", [assignment("f2", "F", [["u1", "scheduled"]])], ["d2"])]),
    ];
    expect(filterLiveBoardGroups(groups, { disciplineId: "d2" }).map((g) => g.occurrence.id)).toEqual(["s2"]);
  });

  it("combina filtros e não muta a entrada", () => {
    const input = fixture();
    const before = JSON.stringify(input);
    expect(filterLiveBoardGroups(input, { status: "open", search: "alfa", sessionIds: ["s-active"] })).toHaveLength(1);
    expect(JSON.stringify(input)).toBe(before);
  });
});

describe("buildLiveBoardFacets", () => {
  it("disciplinas A→Z e sessões cronológicas com 'Sem sessão' por último", () => {
    const groups = [
      group("s2", "future", 2, 3, [project("p2", "B", [assignment("f2", "F", [["u1", "scheduled"]])], ["d-b"])]),
      group("s1", "active", -1, 1, [project("p1", "A", [assignment("f1", "F", [["u1", "available"]])], ["d-a"])]),
      group("s-vazia", "ended", -5, -4, []),
      unassigned([project("p3", "C", [assignment("f3", "F", [["u1", "available"]])], ["d-a"])]),
    ];
    const facets = buildLiveBoardFacets(groups);
    expect(facets.disciplines.map((d) => d.id)).toEqual(["d-a", "d-b"]);
    expect(facets.sessions.map((s) => s.id)).toEqual(["s1", "s2", "unassigned"]);
  });
});

describe("buildLiveEvaluationsPage", () => {
  const response = () => {
    const groups = fixture();
    return { groups: groups.filter((g) => !g.isUnassigned), unassigned: groups.find((g) => g.isUnassigned) ?? null };
  };

  it("monta a página com total, contagem por seção e metadados", () => {
    const page = buildLiveEvaluationsPage({ response: response(), filters: {}, page: 1, pageSize: 50, asOf: NOW, canViewAll: true });
    expect(page.total).toBe(9);
    expect(page.sectionCounts).toEqual({ active: 1, future: 1, ended: 1, unassigned: 1 });
    expect(page.asOf).toBe(NOW.toISOString());
    expect(page.canViewAll).toBe(true);
  });

  it("facets descrevem o escopo — não encolhem quando se filtra", () => {
    const page = buildLiveEvaluationsPage({ response: response(), filters: { sessionIds: ["s-future"] }, page: 1, pageSize: 50, asOf: NOW, canViewAll: false });
    expect(page.total).toBe(2);
    expect(page.facets.sessions.map((s) => s.id)).toEqual(["s-ended", "s-active", "s-future", "unassigned"]);
  });
});

describe("LiveEvaluationsQueryDto", () => {
  it("aplica defaults (escopo all, página 1, 50 por página)", () => {
    expect(LiveEvaluationsQueryDto.parse({})).toMatchObject({ scope: "all", page: 1, pageSize: LIVE_EVALUATIONS_PAGE_SIZE });
  });

  it("coage números da query string e limita o tamanho da página", () => {
    expect(LiveEvaluationsQueryDto.parse({ page: "3", pageSize: "20" })).toMatchObject({ page: 3, pageSize: 20 });
    expect(() => LiveEvaluationsQueryDto.parse({ pageSize: "51" })).toThrow();
    expect(() => LiveEvaluationsQueryDto.parse({ page: "0" })).toThrow();
  });

  it("valida status e asOf", () => {
    expect(() => LiveEvaluationsQueryDto.parse({ status: "foo" })).toThrow();
    expect(() => LiveEvaluationsQueryDto.parse({ asOf: "ontem" })).toThrow();
    expect(LiveEvaluationsQueryDto.parse({ status: "notDone", asOf: NOW.toISOString() }).status).toBe("notDone");
  });
});
