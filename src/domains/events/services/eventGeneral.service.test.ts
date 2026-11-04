import { beforeEach, describe, expect, it, vi } from "vitest";
import { AcademicEvent } from "@app-types/features/event/event.types";

/**
 * Aba "Geral" com Mongo SUBSTITUÍDO. Provam a orquestração: janela de 30 dias repassada aos contadores, total de
 * membros vindo de `memberIds` (e a coleção de auditoria só dizendo quando entraram), limite de tarefas respeitado e
 * as peças (recursos, distribuição, tarefas) montadas com as regras do helper.
 */

const OID = (n: number) => n.toString(16).padStart(24, "0");
const EV = OID(99);
const P_PUB = OID(10);
const P_DRAFT = OID(11);
const A1 = OID(20);
const FORM = OID(40);
const EVALUATOR = OID(2);

const state = vi.hoisted(() => ({
  sinceByResource: {} as Record<string, Date>,
  membershipCall: null as { memberIds: string[]; since: Date } | null,
  urgentLimit: 0,
  overdueNow: null as Date | null,
}));

vi.mock("../repositories/eventGeneral.repository", () => {
  const counter = (key: string, total: number, added: number) =>
    vi.fn(async (_eventId: string, since: Date) => {
      state.sinceByResource[key] = since;
      return { total, added };
    });

  return {
    EventGeneralRepository: {
      countProjects: counter("projects", 24, 3),
      countForms: counter("forms", 10, 10),
      countDisciplines: counter("disciplines", 8, 0),
      countEvaluations: counter("evaluations", 5, 1),
      countTasks: counter("tasks", 6, 2),
      countMembershipsJoinedSince: vi.fn(async (_eventId: string, memberIds: string[], since: Date) => {
        state.membershipCall = { memberIds, since };
        return 2;
      }),
      findProjectsForDistribution: vi.fn(async () => [
        { _id: P_PUB, isPublished: true },
        { _id: P_DRAFT, isPublished: false },
      ]),
      countPendingTasks: vi.fn(async () => 3),
      countOverdueTasks: vi.fn(async (_eventId: string, now: Date) => {
        state.overdueNow = now;
        return 1;
      }),
      findMostUrgentPendingTasks: vi.fn(async (_eventId: string, limit: number) => {
        state.urgentLimit = limit;
        return [
          { _id: OID(300), title: "Atrasada", scope: "event", status: "todo", dueDate: new Date("2020-01-01T00:00:00Z"), checklist: [{ done: true }, { done: false }] },
        ];
      }),
    },
  };
});

vi.mock("@domains/formAssignments/repositories/formAssignment.repository", () => ({
  FormAssignmentRepository: {
    findRawByEvent: vi.fn(async () => [
      {
        _id: A1,
        formId: FORM,
        projectId: P_PUB,
        eventId: EV,
        accessMode: "restricted",
        restrictedToSessionPeriod: true,
        gradedEvaluators: [{ userId: EVALUATOR, name: "Avaliador", role: "evaluator" }],
      },
    ]),
  },
}));

vi.mock("@domains/evaluations/repositories/evaluations.repository", () => ({
  EvaluationsRepository: {
    findSummariesByEvent: vi.fn(async () => [
      {
        _id: OID(500),
        contextType: "event",
        eventId: EV,
        formId: FORM,
        projectId: P_PUB,
        formAssignmentId: A1,
        evaluatorId: EVALUATOR,
        round: 1,
        status: "completed",
        createdAt: new Date("2026-10-10T10:00:00Z"),
        updatedAt: new Date("2026-10-10T11:00:00Z"),
      },
    ]),
  },
}));

import { getEventGeneral } from "./eventGeneral.service";

const event = { id: EV, memberIds: [OID(1), OID(2), OID(3)] } as unknown as AcademicEvent;

describe("getEventGeneral", () => {
  beforeEach(() => {
    state.sinceByResource = {};
    state.membershipCall = null;
    state.urgentLimit = 0;
    state.overdueNow = null;
  });

  it("monta a variação dos recursos; membros usam o total de memberIds", async () => {
    const { resources } = await getEventGeneral(event, { tasksLimit: 4 });

    expect(resources.projects).toEqual({ total: 24, added: 3, changePct: 14 });
    expect(resources.forms).toEqual({ total: 10, added: 10, changePct: null });
    expect(resources.disciplines).toEqual({ total: 8, added: 0, changePct: 0 });
    expect(resources.evaluations).toEqual({ total: 5, added: 1, changePct: 25 });
    expect(resources.tasks).toEqual({ total: 6, added: 2, changePct: 50 });
    expect(resources.members).toEqual({ total: 3, added: 2, changePct: 200 });
  });

  it("todos os contadores recebem a MESMA janela de 30 dias", async () => {
    await getEventGeneral(event, { tasksLimit: 4 });

    const sinces = new Set([...Object.values(state.sinceByResource), state.membershipCall!.since].map((d) => d.getTime()));
    expect(sinces.size).toBe(1);

    const days = (Date.now() - [...sinces][0]) / (24 * 60 * 60 * 1000);
    expect(days).toBeGreaterThan(29.99);
    expect(days).toBeLessThan(30.1);
    expect(state.membershipCall!.memberIds).toEqual(event.memberIds);
  });

  it("distribuição e cobertura vêm das regras do live (publicado avaliado + rascunho)", async () => {
    const { projects } = await getEventGeneral(event, { tasksLimit: 4 });

    expect(projects.total).toBe(2);
    expect(projects.distribution.find((bucket) => bucket.status === "completed")?.count).toBe(1);
    expect(projects.distribution.find((bucket) => bucket.status === "draft")?.count).toBe(1);
    expect(projects.evaluatorCoverage).toEqual({ covered: 1, uncovered: 1, total: 2, percentage: 50 });
  });

  it("tarefas: contadores do repositório, limite repassado e linha com atraso/checklist", async () => {
    const { tasks } = await getEventGeneral(event, { tasksLimit: 7 });

    expect(state.urgentLimit).toBe(7);
    expect(tasks).toMatchObject({ total: 6, pending: 3, overdue: 1 });
    expect(tasks.items).toEqual([
      {
        id: OID(300),
        title: "Atrasada",
        scope: "event",
        status: "todo",
        dueDate: "2020-01-01T00:00:00.000Z",
        overdue: true,
        checklist: { done: 1, total: 2 },
      },
    ]);
    expect(state.overdueNow).toBeInstanceOf(Date);
  });

  it("evento sem memberIds não quebra e conta 0 membros", async () => {
    const { resources } = await getEventGeneral({ id: EV } as unknown as AcademicEvent, { tasksLimit: 4 });
    expect(resources.members.total).toBe(0);
  });
});
