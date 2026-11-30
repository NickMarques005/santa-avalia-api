import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Aba "Projetos" do live com Mongo SUBSTITUÍDO. Provam: (1) quem não gerencia só enxerga os projetos que avalia e só o
 * andamento das PRÓPRIAS avaliações — `scope=all` vira `mine` e o repositório nem recebe as avaliações dos outros;
 * (2) quem gerencia vê tudo, com filtros/ordenação/paginação; (3) e-mail e RA dos integrantes nunca saem.
 */

const OID = (n: number) => n.toString(16).padStart(24, "0");
const EV = OID(99);
const ORG = OID(1);
const EVALUATOR = OID(2);
const OTHER_EVALUATOR = OID(3);
const MANAGER = OID(4);
const P_ROBO = OID(10);
const P_AGUA = OID(11);
const P_SOLO = OID(12);
const A_ROBO = OID(20);
const A_AGUA = OID(21);
const S1 = OID(30);
const S2 = OID(31);
const FORM = OID(40);
const D_BIO = OID(50);

const state = vi.hoisted(() => ({ summaryCalls: [] as { eventId: string; opts: any }[] }));

const evalDoc = (formAssignmentId: string, evaluatorId: string, status: string, projectId: string) => ({
  _id: OID(500 + Number(BigInt(`0x${evaluatorId}`)) + Number(BigInt(`0x${formAssignmentId}`))),
  contextType: "event",
  eventId: EV,
  formId: FORM,
  projectId,
  formAssignmentId,
  evaluatorId,
  status,
  updatedAt: new Date("2026-10-10T11:00:00Z"),
  createdAt: new Date("2026-10-10T10:00:00Z"),
});

vi.mock("@domains/evaluations/repositories/evaluations.repository", () => ({
  EvaluationsRepository: {
    findSummariesByEvent: vi.fn(async (eventId: string, opts: any = {}) => {
      state.summaryCalls.push({ eventId, opts });
      const all = [
        evalDoc(A_ROBO, EVALUATOR, "completed", P_ROBO),
        evalDoc(A_ROBO, OTHER_EVALUATOR, "in_progress", P_ROBO),
        evalDoc(A_AGUA, OTHER_EVALUATOR, "scheduled", P_AGUA),
        evalDoc(A_AGUA, MANAGER, "scheduled", P_AGUA),
      ];
      return all.filter((doc) => !opts.evaluatorId || doc.evaluatorId === opts.evaluatorId);
    }),
  },
}));
vi.mock("@domains/eventSessions/repositories/eventSession.repository", () => ({
  EventSessionRepository: {
    findAllByEventId: vi.fn(async () => [
      { _id: S2, eventId: EV, slotId: null, title: "Tarde", startsAt: new Date("2026-10-10T14:00:00Z"), endsAt: new Date("2026-10-10T16:00:00Z"), orphaned: false },
      { _id: S1, eventId: EV, slotId: null, title: "Manhã", startsAt: new Date("2026-10-10T09:00:00Z"), endsAt: new Date("2026-10-10T12:00:00Z"), orphaned: false },
    ]),
  },
}));
vi.mock("@domains/eventSessions/repositories/projectSessionAssignment.repository", () => ({
  ProjectSessionAssignmentRepository: {
    findByEvent: vi.fn(async () => [
      { formAssignmentId: A_ROBO, eventSessionId: S1 },
      { formAssignmentId: A_AGUA, eventSessionId: S2 },
    ]),
  },
}));
vi.mock("@domains/formAssignments/repositories/formAssignment.repository", () => ({
  FormAssignmentRepository: {
    findRawByEvent: vi.fn(async () => [
      {
        _id: A_ROBO,
        formId: FORM,
        projectId: P_ROBO,
        eventId: EV,
        accessMode: "restricted",
        restrictedToSessionPeriod: true,
        createdAt: new Date("2026-10-01T00:00:00Z"),
        gradedEvaluators: [
          { userId: EVALUATOR, name: "Avaliadora", role: "evaluator" },
          { userId: OTHER_EVALUATOR, name: "Outro", role: "evaluator" },
        ],
      },
      {
        _id: A_AGUA,
        formId: FORM,
        projectId: P_AGUA,
        eventId: EV,
        accessMode: "restricted",
        restrictedToSessionPeriod: true,
        createdAt: new Date("2026-10-01T00:00:00Z"),
        gradedEvaluators: [
          { userId: OTHER_EVALUATOR, name: "Outro", role: "evaluator" },
          { userId: MANAGER, name: "Gestor", role: "monitor" },
        ],
      },
    ]),
  },
}));
vi.mock("../repositories/eventLive.repository", () => ({
  EventLiveRepository: {
    findProjects: vi.fn(async () => [
      {
        _id: P_ROBO,
        name: "Robô",
        description: "Braço mecânico",
        image: { url: "https://img/robo.png" },
        disciplineIds: [D_BIO],
        groupMembers: [{ id: "m1", name: "Ana", avatar: null, isLeader: true, email: "ana@escola.com", ra: "RA-123" }],
      },
      { _id: P_AGUA, name: "Água", description: null, disciplineIds: [], groupMembers: [{ id: "m2", name: "Bia" }] },
      { _id: P_SOLO, name: "Sem vínculo", disciplineIds: [], groupMembers: [{ id: "m3", name: "Caio" }] },
    ]),
    findDisciplineCards: vi.fn(async () => [{ _id: D_BIO, name: "Biologia" }]),
  },
}));

import { getLiveProject, getLiveProjects } from "./eventLiveProjects.service";
import { LiveProjectsQueryDto } from "../dtos/eventLiveProjects.dto";

const event = {
  id: EV,
  period: { slots: [] },
  members: [
    { id: ORG, uid: "uid-org", name: "Org", role: "professor", isOrganizer: true },
    { id: EVALUATOR, uid: "uid-eval", name: "Avaliadora", role: "evaluator" },
    { id: OTHER_EVALUATOR, uid: "uid-other", name: "Outro", role: "evaluator" },
    { id: MANAGER, uid: "uid-gestor", name: "Gestor", role: "monitor" },
  ],
  settings: { roles: { evaluator: { canGrade: true }, monitor: { canManageEvaluations: true } } },
} as never;

const query = (over: object = {}) => LiveProjectsQueryDto.parse(over);
const ids = (items: { id: string }[]) => items.map((item) => item.id);

beforeEach(() => {
  state.summaryCalls = [];
});

describe("getLiveProjects — quem gerencia", () => {
  it("scope=all lista todos os projetos do live com o agregado", async () => {
    const page = await getLiveProjects(event, "uid-org", query({ scope: "all" }));

    expect(page.total).toBe(3);
    expect(ids(page.items)).toEqual([P_AGUA, P_ROBO, P_SOLO]); // Água, Robô, Sem vínculo
    expect(page.items.find((p) => p.id === P_ROBO)).toMatchObject({
      totalEvaluations: 2,
      completedEvaluations: 1,
      evaluationState: "in_progress",
      sessionIds: [S1],
      description: "Braço mecânico",
      avatarUrl: "https://img/robo.png",
    });
    expect(page.items.find((p) => p.id === P_SOLO)).toMatchObject({ evaluationState: "unassigned", totalEvaluations: 0 });
    expect(page.summary).toEqual({ total: 3, completed: 0, inProgress: 1, pending: 1, open: 0, unassigned: 1 });
  });

  it("carrega as avaliações de TODOS (sem filtrar por avaliador)", async () => {
    await getLiveProjects(event, "uid-org", query({ scope: "all" }));
    expect(state.summaryCalls[0].opts.evaluatorId).toBeUndefined();
  });

  it("scope=mine traz só os projetos em que o próprio gestor avalia, mas com o andamento de todos", async () => {
    const page = await getLiveProjects(event, "uid-gestor", query({ scope: "mine" }));
    expect(ids(page.items)).toEqual([P_AGUA]);
    expect(page.items[0]).toMatchObject({ isAssignedToMe: true, totalEvaluations: 2, completedEvaluations: 0 });
    // resumo/facets descrevem o escopo, não os filtros
    expect(page.summary.total).toBe(1);
  });

  it("filtra, ordena e pagina; resumo e facets não encolhem com os filtros", async () => {
    const filtered = await getLiveProjects(event, "uid-org", query({ scope: "all", search: "robo", pageSize: 1 }));
    expect(ids(filtered.items)).toEqual([P_ROBO]);
    expect(filtered.total).toBe(1);
    expect(filtered.summary.total).toBe(3);
    expect(filtered.facets.disciplines.map((d) => d.name)).toEqual(["Biologia"]);
    expect(filtered.facets.sessions).toEqual([
      { id: S1, title: "Manhã" },
      { id: S2, title: "Tarde" },
    ]);

    const secondPage = await getLiveProjects(event, "uid-org", query({ scope: "all", page: 2, pageSize: 2 }));
    expect(ids(secondPage.items)).toEqual([P_SOLO]);
    expect(secondPage.total).toBe(3);

    const bySession = await getLiveProjects(event, "uid-org", query({ scope: "all", sessionId: S2 }));
    expect(ids(bySession.items)).toEqual([P_AGUA]);

    const byProgress = await getLiveProjects(event, "uid-org", query({ scope: "all", sort: "progressDesc" }));
    expect(byProgress.items[0].id).toBe(P_ROBO);
  });
});

describe("getLiveProjects — quem não gerencia", () => {
  it("scope=all lista todos os projetos do evento; scope=mine só os que avalia", async () => {
    const all = await getLiveProjects(event, "uid-eval", query({ scope: "all" }));
    expect(all).not.toHaveProperty("canViewAll");
    expect(all.total).toBeGreaterThan(1);
    expect(ids(all.items)).toContain(P_ROBO);

    const mine = await getLiveProjects(event, "uid-eval", query({ scope: "mine" }));
    expect(ids(mine.items)).toEqual([P_ROBO]);
  });

  it("o andamento conta só as próprias avaliações e o repositório recebe só o id dele", async () => {
    const page = await getLiveProjects(event, "uid-eval", query({ scope: "mine" }));
    // o outro avaliador do mesmo vínculo está "em andamento", mas isso não pode contaminar o estado do projeto
    expect(page.items[0]).toMatchObject({ totalEvaluations: 1, completedEvaluations: 1, evaluationState: "completed" });
    expect(state.summaryCalls[0].opts.evaluatorId).toBe(EVALUATOR);
  });

  it("projeto que ele não avalia vem sem andamento e fica fora do resumo e do filtro de status", async () => {
    const page = await getLiveProjects(event, "uid-eval", query({ scope: "all" }));
    const others = page.items.filter((project) => project.id !== P_ROBO);
    expect(others.length).toBeGreaterThan(0);
    others.forEach((project) =>
      expect(project).toMatchObject({ isAssignedToMe: false, evaluationState: null, totalEvaluations: 0, completedEvaluations: 0 }),
    );
    const { total, ...byState } = page.summary;
    expect(total).toBe(page.total);
    expect(Object.values(byState).reduce((sum, count) => sum + count, 0)).toBe(1);

    const unassigned = await getLiveProjects(event, "uid-eval", query({ scope: "all", state: "unassigned" }));
    expect(unassigned.items).toEqual([]);
  });

  it("nunca devolve e-mail ou RA dos integrantes (nem para quem gerencia)", async () => {
    for (const uid of ["uid-eval", "uid-org"]) {
      const page = await getLiveProjects(event, uid, query({ scope: "all" }));
      const json = JSON.stringify(page);
      expect(json).not.toContain("ana@escola.com");
      expect(json).not.toContain("RA-123");
    }
  });

  it("quem não avalia nada: Meus vazio e, em Todos, nenhum andamento", async () => {
    const mine = await getLiveProjects(event, "uid-estranho", query({ scope: "mine" }));
    expect(mine.items).toEqual([]);
    const all = await getLiveProjects(event, "uid-estranho", query({ scope: "all" }));
    all.items.forEach((project) => expect(project.evaluationState).toBeNull());
  });
});

describe("getLiveProject", () => {
  it("devolve o projeto para quem gerencia, mesmo sem avaliar", async () => {
    const project = await getLiveProject(event, "uid-org", P_SOLO);
    expect(project).toMatchObject({ id: P_SOLO, evaluationState: "unassigned" });
  });

  it("devolve o projeto que o avaliador avalia", async () => {
    const project = await getLiveProject(event, "uid-eval", P_ROBO);
    expect(project).toMatchObject({ id: P_ROBO, isAssignedToMe: true });
  });

  it("quem não gerencia abre um projeto que não avalia, mas sem o andamento", async () => {
    const project = await getLiveProject(event, "uid-eval", P_AGUA);
    expect(project).toMatchObject({ id: P_AGUA, isAssignedToMe: false, evaluationState: null });
  });

  it("404 para projeto que não participa do live", async () => {
    await expect(getLiveProject(event, "uid-org", OID(777))).rejects.toMatchObject({ statusCode: 404 });
  });

  it("400 para id malformado", async () => {
    await expect(getLiveProject(event, "uid-org", "nao-e-id")).rejects.toMatchObject({ statusCode: 400 });
  });
});
