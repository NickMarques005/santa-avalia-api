import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Listagens de avaliação do live com Mongo SUBSTITUÍDO. Provam as duas garantias de privacidade: (1) quem não gerencia
 * só enxerga as PRÓPRIAS avaliações, mesmo pedindo as de outro; (2) nada além do andamento sai — nem respostas,
 * nem comentário, nem nota — mesmo que o repositório devolvesse esses campos.
 */

const SECRET = "CONTEUDO-DA-AVALIACAO";
const OID = (n: number) => n.toString(16).padStart(24, "0");
const ORG = OID(1);
const EVALUATOR = OID(2);
const OTHER_EVALUATOR = OID(3);
const PROJECT = OID(10);
const OTHER_PROJECT = OID(11);
const ASSIGNMENT = OID(20);
const SESSION = OID(30);
const FORM = OID(40);

const state = vi.hoisted(() => ({ summaryCalls: [] as { eventId: string; opts: any }[] }));

const evalDoc = (evaluatorId: string, status: string, extra: object = {}) => ({
  _id: OID(100 + Number(BigInt(`0x${evaluatorId}`))),
  contextType: "event",
  eventId: OID(99),
  formId: FORM,
  projectId: PROJECT,
  formAssignmentId: ASSIGNMENT,
  evaluatorId,
  status,
  updatedAt: new Date("2026-10-10T11:00:00Z"),
  createdAt: new Date("2026-10-10T10:00:00Z"),
  // campos que NUNCA podem sair — o repositório de verdade nem os traz, mas o serviço não pode depender disso
  answers: [{ questionId: "q1", answer: SECRET }],
  generalFeedback: SECRET,
  finalGrade: 9.9,
  ...extra,
});

vi.mock("@domains/evaluations/repositories/evaluations.repository", () => ({
  EvaluationsRepository: {
    findSummariesByEvent: vi.fn(async (eventId: string, opts: any = {}) => {
      state.summaryCalls.push({ eventId, opts });
      const all = [evalDoc(EVALUATOR, "in_progress"), evalDoc(OTHER_EVALUATOR, "completed")];
      return all
        .filter((doc) => !opts.evaluatorId || doc.evaluatorId === opts.evaluatorId)
        .filter((doc) => !opts.statuses || opts.statuses.includes(doc.status));
    }),
  },
}));
vi.mock("@domains/eventSessions/repositories/eventSession.repository", () => ({
  EventSessionRepository: {
    findAllByEventId: vi.fn(async () => [
      { _id: SESSION, eventId: OID(99), slotId: "slot-1", startsAt: new Date("2026-10-10T10:00:00Z"), endsAt: new Date("2026-10-10T14:00:00Z"), orphaned: false },
    ]),
  },
}));
vi.mock("@domains/eventSessions/repositories/projectSessionAssignment.repository", () => ({
  ProjectSessionAssignmentRepository: { findByEvent: vi.fn(async () => [{ formAssignmentId: ASSIGNMENT, eventSessionId: SESSION }]) },
}));
vi.mock("@domains/formAssignments/repositories/formAssignment.repository", () => ({
  FormAssignmentRepository: {
    findRawByEvent: vi.fn(async () => [
      {
        _id: ASSIGNMENT,
        formId: FORM,
        projectId: PROJECT,
        eventId: OID(99),
        accessMode: "restricted",
        restrictedToSessionPeriod: true,
        relativeWeight: 70,
        createdAt: new Date("2026-10-01T00:00:00Z"),
        gradedEvaluators: [
          { userId: EVALUATOR, name: "Avaliadora", role: "evaluator", consolidationWeight: 3 },
          { userId: OTHER_EVALUATOR, name: "Outro", role: "evaluator", consolidationWeight: 1 },
        ],
      },
    ]),
  },
}));
vi.mock("../repositories/eventLive.repository", () => ({
  EventLiveRepository: {
    findProjectCards: vi.fn(async () => [{ _id: PROJECT, name: "Robô", image: { url: "https://img/robo.png" }, disciplineIds: [] }]),
    findDisciplineCards: vi.fn(async () => []),
    findFormTitles: vi.fn(async () => [{ _id: FORM, title: "Rubrica" }]),
  },
}));

import {
  getLiveActiveEvaluations,
  getLiveEvaluationGroups,
  getLiveEvaluations,
  getLiveProjectSessions,
  resolveLiveEvaluationScope,
} from "./eventLiveEvaluations.service";

const event = {
  id: OID(99),
  period: { slots: [] },
  effectiveStartAt: "2026-10-10T09:00:00.000Z",
  effectiveEndAt: "2026-10-10T18:00:00.000Z",
  members: [
    { id: ORG, uid: "uid-org", name: "Org", role: "professor", isOrganizer: true },
    { id: EVALUATOR, uid: "uid-eval", name: "Avaliadora", role: "evaluator" },
    { id: OTHER_EVALUATOR, uid: "uid-other", name: "Outro", role: "evaluator" },
    { id: OID(4), uid: "uid-gestor", name: "Gestor", role: "monitor" },
  ],
  settings: {
    roles: {
      evaluator: { canGrade: true },
      monitor: { canManageEvaluations: true },
    },
  },
} as never;

// "Avaliações anônimas" ligado: quem não gerencia volta a ver só as próprias linhas.
const anonymousEvent = {
  ...(event as object),
  settings: { ...(event as { settings: object }).settings, evaluation: { anonymous: true } },
} as never;

beforeEach(() => {
  state.summaryCalls = [];
});

describe("resolveLiveEvaluationScope", () => {
  it("organizador e quem gerencia avaliações veem todos e podem filtrar por avaliador", () => {
    expect(resolveLiveEvaluationScope(event, "uid-org", EVALUATOR)).toEqual({ scoped: false, evaluatorId: EVALUATOR, showPeers: false });
    expect(resolveLiveEvaluationScope(event, "uid-gestor")).toEqual({ scoped: false, evaluatorId: null, showPeers: false });
  });

  it("os demais ficam restritos ao próprio id, ignorando o avaliador pedido; colegas só sem anonimato e fora de 'Minhas'", () => {
    expect(resolveLiveEvaluationScope(event, "uid-eval")).toEqual({ scoped: true, evaluatorId: EVALUATOR, showPeers: true });
    expect(resolveLiveEvaluationScope(event, "uid-eval", OTHER_EVALUATOR)).toEqual({ scoped: true, evaluatorId: EVALUATOR, showPeers: false });
    expect(resolveLiveEvaluationScope(anonymousEvent, "uid-eval")).toEqual({ scoped: true, evaluatorId: EVALUATOR, showPeers: false });
  });

  it("quem nem é membro não casa com nenhum avaliador", () => {
    const scope = resolveLiveEvaluationScope(event, "uid-estranho");
    expect(scope.scoped).toBe(true);
    expect([EVALUATOR, OTHER_EVALUATOR, ORG]).not.toContain(scope.evaluatorId);
  });
});

describe("getLiveEvaluationGroups", () => {
  it("organizador vê todos os avaliadores, com os pesos de configuração", async () => {
    const { groups } = await getLiveEvaluationGroups(event, "uid-org");
    const rows = groups[0].projects[0].formAssignments[0];

    expect(rows.evaluators.map((r) => r.evaluator.userId)).toEqual([EVALUATOR, OTHER_EVALUATOR]);
    expect(rows.formAssignment.relativeWeight).toBe(70);
    expect(rows.evaluators[0].evaluator.consolidationWeight).toBe(3);
    expect(rows.aggregateStatus).toBe("in_progress");
    expect(groups[0]).toMatchObject({ temporalState: expect.any(String), occurrence: { id: SESSION } });
    expect(rows.formName).toBe("Rubrica");
  });

  it("avaliador comum só vê a própria avaliação mesmo pedindo a de outro — e a consulta já sai filtrada", async () => {
    const { groups } = await getLiveEvaluationGroups(event, "uid-eval", OTHER_EVALUATOR);
    const fa = groups[0].projects[0].formAssignments[0];

    expect(fa.evaluators.map((r) => r.evaluator.userId)).toEqual([EVALUATOR]);
    expect(fa.formAssignment.gradedEvaluators.map((e) => e.userId)).toEqual([EVALUATOR]);
    expect(fa.formAssignment.relativeWeight).toBeNull();
    expect(fa.evaluators[0].evaluator).not.toHaveProperty("consolidationWeight");
    expect(state.summaryCalls[0].opts.evaluatorId).toBe(EVALUATOR);
    expect(JSON.stringify(groups)).not.toContain("Outro");
  });

  it("só o andamento sai: nem respostas, nem comentário, nem nota", async () => {
    const response = await getLiveEvaluationGroups(event, "uid-org");
    const serialized = JSON.stringify(response);

    expect(serialized).not.toContain(SECRET);
    expect(serialized).not.toContain("9.9");
    expect(serialized).not.toContain("answers");
    expect(serialized).not.toContain("generalFeedback");
    expect(serialized).not.toContain("finalGrade");
    expect(response.groups[0].projects[0].formAssignments[0].evaluators[0].evaluation).toMatchObject({
      status: "in_progress",
      evaluatorId: EVALUATOR,
      lockedAt: null,
      updatedAt: "2026-10-10T11:00:00.000Z",
    });
  });

  it("avaliador inválido → 400 (não consulta o banco)", async () => {
    await expect(getLiveEvaluationGroups(event, "uid-org", "isso-nao-e-objectid")).rejects.toMatchObject({ statusCode: 400 });
    expect(state.summaryCalls).toHaveLength(0);
  });
});

const boardQuery = (extra: object = {}) => ({ scope: "all" as const, page: 1, pageSize: 50, ...extra });

describe("getLiveEvaluations", () => {
  it("organizador vê todos os avaliadores, com totais e canViewAll", async () => {
    const page = await getLiveEvaluations(event, "uid-org", boardQuery());

    expect(page.canViewAll).toBe(true);
    expect(page.total).toBe(2);
    expect(page.groups[0].section).toBeDefined();
    expect(page.groups[0].projects[0].formAssignments[0].summary).toEqual({ total: 2, completed: 1, noGrade: 0, overdue: 0, inProgress: 1 });
    expect(page.facets.sessions.map((session) => session.id)).toEqual([SESSION]);
  });

  it("scope=mine restringe ao próprio avaliador, mesmo para quem vê todos", async () => {
    const page = await getLiveEvaluations(event, "uid-eval", boardQuery({ scope: "mine" }));
    expect(page.total).toBe(1);
    expect(state.summaryCalls[0].opts.evaluatorId).toBe(EVALUATOR);
  });

  it("quem não gerencia, com avaliações anônimas, é forçado a mine (scope=all) e canViewAll avisa o front", async () => {
    const page = await getLiveEvaluations(anonymousEvent, "uid-eval", boardQuery({ scope: "all" }));
    expect(page.canViewAll).toBe(false);
    expect(page.total).toBe(1);
    expect(JSON.stringify(page)).not.toContain("Outro");
    expect(state.summaryCalls[0].opts.evaluatorId).toBe(EVALUATOR);
  });

  it("quem não gerencia, sem anonimato, vê os colegas dos próprios vínculos (sem pesos)", async () => {
    const page = await getLiveEvaluations(event, "uid-eval", boardQuery({ scope: "all" }));
    const fa = page.groups[0].projects[0].formAssignments[0];
    expect(page.canViewAll).toBe(false);
    expect(fa.evaluators.map((r) => r.evaluator.userId)).toEqual([EVALUATOR, OTHER_EVALUATOR]);
    expect(fa.formAssignment.relativeWeight).toBeNull();
    expect(state.summaryCalls[0].opts.evaluatorId).toBeUndefined();
  });

  it("só o andamento sai: nem respostas, nem comentário, nem nota", async () => {
    const serialized = JSON.stringify(await getLiveEvaluations(event, "uid-org", boardQuery()));
    expect(serialized).not.toContain(SECRET);
    expect(serialized).not.toContain("answers");
    expect(serialized).not.toContain("finalGrade");
  });

  it("aplica os filtros no servidor e pagina por avaliação", async () => {
    const completed = await getLiveEvaluations(event, "uid-org", boardQuery({ status: "completed" }));
    expect(completed.total).toBe(2);

    const none = await getLiveEvaluations(event, "uid-org", boardQuery({ search: "inexistente" }));
    expect(none.total).toBe(0);
    expect(none.groups).toEqual([]);
    expect(none.facets.sessions).toHaveLength(1);

    const page2 = await getLiveEvaluations(event, "uid-org", boardQuery({ pageSize: 1, page: 2 }));
    expect(page2.groups[0].projects[0].formAssignments[0].evaluators).toHaveLength(1);
    expect(page2.groups[0].projects[0].formAssignments[0].summary.total).toBe(2);
  });

  it("asOf congela o relógio entre as páginas; futuro é ignorado", async () => {
    const frozen = "2026-10-10T08:00:00.000Z";
    expect((await getLiveEvaluations(event, "uid-org", boardQuery({ asOf: frozen }))).asOf).toBe(frozen);

    const future = new Date(Date.now() + 86_400_000).toISOString();
    expect((await getLiveEvaluations(event, "uid-org", boardQuery({ asOf: future }))).asOf).not.toBe(future);
  });
});

describe("getLiveProjectSessions", () => {
  it("devolve só as sessões do projeto pedido; projeto sem vínculo resulta em vazio", async () => {
    const own = await getLiveProjectSessions(event, "uid-org", PROJECT);
    expect(own.groups.map((g) => g.occurrence.id)).toEqual([SESSION]);

    const other = await getLiveProjectSessions(event, "uid-org", OTHER_PROJECT);
    expect(other).toEqual({ groups: [], unassigned: null });
  });

  it("projectId inválido → 400", async () => {
    await expect(getLiveProjectSessions(event, "uid-org", "xyz")).rejects.toMatchObject({ statusCode: 400 });
  });

  it("a visão restrita (avaliações anônimas) também vale aqui", async () => {
    const { groups } = await getLiveProjectSessions(anonymousEvent, "uid-eval", PROJECT);
    expect(groups[0].projects[0].formAssignments[0].evaluators.map((r) => r.evaluator.userId)).toEqual([EVALUATOR]);
  });
});

describe("getLiveActiveEvaluations", () => {
  it("organizador vê quem está avaliando agora (só in_progress), com nomes resolvidos e sem conteúdo", async () => {
    const rows = await getLiveActiveEvaluations(event, "uid-org");

    expect(state.summaryCalls[0].opts.statuses).toEqual(["in_progress"]);
    expect(rows).toEqual([
      {
        evaluationId: expect.any(String),
        evaluator: { id: EVALUATOR, name: "Avaliadora" },
        projectId: PROJECT,
        projectName: "Robô",
        formAssignmentId: ASSIGNMENT,
        formName: "Rubrica",
        lastActivityAt: "2026-10-10T11:00:00.000Z",
      },
    ]);
    expect(JSON.stringify(rows)).not.toContain(SECRET);
  });

  it("avaliador comum só vê a própria; quem não é avaliador em andamento não vê ninguém", async () => {
    expect((await getLiveActiveEvaluations(event, "uid-eval")).map((r) => r.evaluator.id)).toEqual([EVALUATOR]);
    expect(state.summaryCalls[0].opts.evaluatorId).toBe(EVALUATOR);

    expect(await getLiveActiveEvaluations(event, "uid-other")).toEqual([]); // a avaliação dele está concluída
  });
});
