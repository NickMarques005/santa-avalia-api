import { describe, expect, it } from "vitest";
import { LiveRawFormAssignment } from "./eventLiveEvaluations.helper";
import {
  GeneralProjectsInput,
  allocatePercentages,
  buildGeneralProjects,
  buildGeneralTasks,
  computeResourceStat,
  toGeneralTaskItem,
} from "./eventGeneral.helper";

describe("computeResourceStat", () => {
  it("calcula o crescimento sobre o total de N dias atrás", () => {
    expect(computeResourceStat(24, 3)).toEqual({ total: 24, added: 3, changePct: 14 }); // 3 / 21
  });

  it("sem novos: 0% (e não null)", () => {
    expect(computeResourceStat(8, 0)).toEqual({ total: 8, added: 0, changePct: 0 });
  });

  it("nasceu tudo dentro da janela: sem base de comparação (null)", () => {
    expect(computeResourceStat(5, 5)).toEqual({ total: 5, added: 5, changePct: null });
  });

  it("recurso vazio: nada a comparar", () => {
    expect(computeResourceStat(0, 0)).toEqual({ total: 0, added: 0, changePct: 0 });
  });

  it("não deixa `added` passar do total (dado inconsistente não gera % absurdo)", () => {
    expect(computeResourceStat(3, 9)).toEqual({ total: 3, added: 3, changePct: null });
    expect(computeResourceStat(3, -2)).toEqual({ total: 3, added: 0, changePct: 0 });
  });
});

describe("allocatePercentages", () => {
  it("fecha em 100 mesmo quando o arredondamento simples daria 99", () => {
    // 9/24=37,5 · 7/24=29,17 · 4/24=16,67 · 3/24=12,5 · 1/24=4,17 → round() simples soma 101
    const result = allocatePercentages([9, 7, 4, 3, 1]);
    expect(result.reduce((a, b) => a + b, 0)).toBe(100);
    expect(result).toEqual([38, 29, 17, 12, 4]);
  });

  it("três partes iguais: 34/33/33", () => {
    expect(allocatePercentages([1, 1, 1])).toEqual([34, 33, 33]);
  });

  it("zeros ficam em 0 e o total 0 não divide por zero", () => {
    expect(allocatePercentages([0, 4, 0])).toEqual([0, 100, 0]);
    expect(allocatePercentages([0, 0, 0])).toEqual([0, 0, 0]);
    expect(allocatePercentages([])).toEqual([]);
  });
});

const evaluator = (userId: string) => ({ userId, name: `Avaliador ${userId}`, avatarUrl: null, role: "evaluator" });

const assignment = (id: string, projectId: string, evaluators: string[]): LiveRawFormAssignment => ({
  id,
  formId: `form-${id}`,
  projectId,
  eventId: "ev",
  gradedEvaluators: evaluators.map(evaluator),
  accessMode: "restricted",
  restrictedToSessionPeriod: true,
});

const evaluation = (formAssignmentId: string, evaluatorId: string, status: string, round = 1) =>
  ({ formAssignmentId, evaluatorId, round, status }) as GeneralProjectsInput["evaluations"][number];

describe("buildGeneralProjects", () => {
  const projects = [
    { id: "p-draft", isPublished: false },
    { id: "p-sem", isPublished: true }, // publicado, sem avaliador
    { id: "p-aguarda", isPublished: true },
    { id: "p-andamento", isPublished: true },
    { id: "p-pronto", isPublished: true },
  ];

  const input: GeneralProjectsInput = {
    projects,
    formAssignments: [
      assignment("a1", "p-aguarda", ["u1"]),
      assignment("a2", "p-andamento", ["u1", "u2"]),
      assignment("a3", "p-pronto", ["u1"]),
    ],
    evaluations: [
      evaluation("a2", "u1", "completed"),
      evaluation("a2", "u2", "scheduled"),
      evaluation("a3", "u1", "completed"),
    ],
  };

  it("classifica pelo mesmo estado do live e separa rascunho", () => {
    const { total, distribution } = buildGeneralProjects(input);
    const count = (status: string) => distribution.find((bucket) => bucket.status === status)?.count;

    expect(total).toBe(5);
    expect(count("draft")).toBe(1);
    expect(count("unassigned")).toBe(1);
    expect(count("pending")).toBe(1);
    expect(count("in_progress")).toBe(1);
    expect(count("completed")).toBe(1);
  });

  it("devolve sempre os 5 status, na ordem fixa, com percentuais que somam 100", () => {
    const { distribution } = buildGeneralProjects(input);
    expect(distribution.map((bucket) => bucket.status)).toEqual([
      "completed",
      "in_progress",
      "pending",
      "unassigned",
      "draft",
    ]);
    expect(distribution.reduce((sum, bucket) => sum + bucket.percentage, 0)).toBe(100);
  });

  it("com o evento encerrado mostra o resultado final: avaliado, incompleto e não avaliado", () => {
    const { distribution } = buildGeneralProjects({ ...input, eventClosed: true });
    const count = (status: string) => distribution.find((bucket) => bucket.status === status)?.count;

    expect(distribution.map((bucket) => bucket.status)).toEqual(["completed", "incomplete", "not_evaluated", "draft"]);
    expect(count("completed")).toBe(1); // p-pronto
    expect(count("incomplete")).toBe(1); // p-andamento: 1 de 2 concluídas
    expect(count("not_evaluated")).toBe(2); // p-aguarda e p-sem
    expect(count("draft")).toBe(1);
    expect(distribution.reduce((sum, bucket) => sum + bucket.percentage, 0)).toBe(100);
  });

  it("rascunho conta como rascunho mesmo com avaliador configurado, mas entra na cobertura", () => {
    const result = buildGeneralProjects({
      projects: [{ id: "p-draft", isPublished: false }],
      formAssignments: [assignment("a1", "p-draft", ["u1"])],
      evaluations: [],
    });

    expect(result.distribution.find((bucket) => bucket.status === "draft")?.count).toBe(1);
    expect(result.distribution.find((bucket) => bucket.status === "pending")?.count).toBe(0);
    expect(result.evaluatorCoverage).toEqual({ covered: 1, uncovered: 0, total: 1, percentage: 100 });
  });

  it("cobertura = projetos com ao menos 1 avaliador configurado", () => {
    const { evaluatorCoverage } = buildGeneralProjects(input);
    // p-draft e p-sem não têm avaliador; os outros 3 têm
    expect(evaluatorCoverage).toEqual({ covered: 3, uncovered: 2, total: 5, percentage: 60 });
  });

  it("vínculo sem avaliadores não cobre o projeto", () => {
    const { evaluatorCoverage } = buildGeneralProjects({
      projects: [{ id: "p1", isPublished: true }],
      formAssignments: [assignment("a1", "p1", [])],
      evaluations: [],
    });
    expect(evaluatorCoverage.covered).toBe(0);
  });

  it("usa a rodada mais recente por vínculo × avaliador", () => {
    const { distribution } = buildGeneralProjects({
      projects: [{ id: "p1", isPublished: true }],
      formAssignments: [assignment("a1", "p1", ["u1"])],
      evaluations: [evaluation("a1", "u1", "not_evaluated", 1), evaluation("a1", "u1", "completed", 2)],
    });
    expect(distribution.find((bucket) => bucket.status === "completed")?.count).toBe(1);
  });

  it("evento sem projetos: tudo zerado, sem divisão por zero", () => {
    const result = buildGeneralProjects({ projects: [], formAssignments: [], evaluations: [] });
    expect(result.total).toBe(0);
    expect(result.distribution.every((bucket) => bucket.count === 0 && bucket.percentage === 0)).toBe(true);
    expect(result.evaluatorCoverage).toEqual({ covered: 0, uncovered: 0, total: 0, percentage: 0 });
  });
});

describe("toGeneralTaskItem", () => {
  const now = new Date("2026-10-10T12:00:00Z");

  it("marca atrasada pelo prazo e conta o checklist", () => {
    const item = toGeneralTaskItem(
      {
        _id: "t1",
        title: "Revisar avaliadores",
        scope: "event",
        status: "in_progress",
        dueDate: new Date("2026-10-09T00:00:00Z"),
        checklist: [{ done: true }, { done: false }, { done: true }],
      },
      now,
    );

    expect(item).toEqual({
      id: "t1",
      title: "Revisar avaliadores",
      scope: "event",
      status: "in_progress",
      dueDate: "2026-10-09T00:00:00.000Z",
      overdue: true,
      checklist: { done: 2, total: 3 },
    });
  });

  it("sem prazo nunca é atrasada; sem checklist, checklist null", () => {
    const item = toGeneralTaskItem({ _id: "t2", title: "Sem prazo", scope: "project", status: "todo", dueDate: null, checklist: [] }, now);
    expect(item.overdue).toBe(false);
    expect(item.dueDate).toBeNull();
    expect(item.checklist).toBeNull();
    expect(item.scope).toBe("project");
  });

  it("prazo futuro não é atrasada", () => {
    const item = toGeneralTaskItem({ _id: "t3", title: "Futura", scope: "event", status: "blocked", dueDate: "2026-12-01T00:00:00Z" }, now);
    expect(item.overdue).toBe(false);
    expect(item.status).toBe("blocked");
  });

  it("status/escopo fora do esperado caem no padrão seguro", () => {
    const item = toGeneralTaskItem({ _id: "t4", title: "Estranha", scope: "personal", status: "done" }, now);
    expect(item.scope).toBe("event");
    expect(item.status).toBe("todo");
  });
});

describe("buildGeneralTasks", () => {
  it("mantém os contadores e converte as linhas", () => {
    const result = buildGeneralTasks({
      total: 6,
      pending: 3,
      overdue: 1,
      items: [{ _id: "t1", title: "A", scope: "event", status: "todo" }],
      now: new Date("2026-10-10T12:00:00Z"),
    });
    expect(result).toMatchObject({ total: 6, pending: 3, overdue: 1 });
    expect(result.items).toHaveLength(1);
  });
});
