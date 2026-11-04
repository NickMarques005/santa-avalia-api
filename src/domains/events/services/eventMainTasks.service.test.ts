import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Tarefas principais do evento (checklist) com as fontes SUBSTITUÍDAS. Fase 5: `responses` (≥1 avaliação enviada) e
 * `report` (≥1 relatório gerado) deixaram de ser `false` fixo; `closed` ganha a conquista ao encerrar; o guard barato
 * evita recalcular tudo a cada avaliação enviada.
 */

const src = vi.hoisted(() => ({
  projects: [] as { _id: string }[],
  formsCount: 0,
  assigned: [] as string[],
  completedEvaluations: 0,
  hasReport: false,
  achieved: [] as string[], // `completedMainTasks` do evento
  event: null as Record<string, any> | null,
}));

vi.mock("../../projects/repositories/project.repository", () => ({ findProjectsByEventId: vi.fn(async () => src.projects) }));
vi.mock("../../forms/repositories/form.repository", () => ({ countForms: vi.fn(async () => src.formsCount) }));
vi.mock("../../formAssignments/repositories/formAssignment.repository", () => ({
  findProjectIdsWithAssignmentByEvent: vi.fn(async () => src.assigned),
}));
vi.mock("../../evaluations/repositories/evaluations.repository", () => ({
  EvaluationsRepository: { countByEventAndStatuses: vi.fn(async () => src.completedEvaluations) },
}));
vi.mock("../../reports/repositories/report.repository", () => ({ existsGeneratedReportByEvent: vi.fn(async () => src.hasReport) }));
vi.mock("../helpers/loadEventWithMembers.helper", () => ({ getEventWithMembers: vi.fn(async () => src.event) }));
const lifecycle = vi.hoisted(() => ({ transitionToCompleted: vi.fn(async () => ({ id: "e1" })) }));
vi.mock("../repositories/eventLifecycle.repository", () => lifecycle);
vi.mock("../helpers/emitEventLifecycleSocket.helper", () => ({ emitEventLifecycleSocket: vi.fn() }));
vi.mock("../helpers/emitEventMainTaskSocket.helper", () => ({ emitEventMainTaskSocket: vi.fn() }));
vi.mock("@utils/helpers/user/resolveUserObjectId.helper", () => ({ resolveUserObjectId: vi.fn(async () => "oid-user") }));

const eventModel = vi.hoisted(() => ({
  exists: vi.fn(),
  findOneAndUpdate: vi.fn(),
}));
vi.mock("../models/event.model", () => ({ AcademicEventModel: eventModel }));

import { emitEventMainTaskSocket } from "../helpers/emitEventMainTaskSocket.helper";
import { emitEventLifecycleSocket } from "../helpers/emitEventLifecycleSocket.helper";
import { checkAndNotifyMainTaskProgress, checkMainTaskProgressIfPending, computeEventMainTaskStatuses } from "./eventMainTasks.service";

const baseEvent = (patch: Record<string, unknown> = {}) => ({
  id: "e1",
  description: "Feira",
  effectiveStartAt: "2026-10-03T10:00:00.000Z",
  effectiveEndAt: "2026-10-03T18:00:00.000Z",
  memberIds: ["a", "b"],
  isPublished: true,
  status: "in_progress",
  ...patch,
});

beforeEach(() => {
  vi.clearAllMocks();
  src.projects = [{ _id: "p1" }];
  src.formsCount = 1;
  src.assigned = ["p1"];
  src.completedEvaluations = 0;
  src.hasReport = false;
  src.achieved = [];
  src.event = baseEvent();
  eventModel.exists.mockImplementation(async (filter: { completedMainTasks: string }) => (src.achieved.includes(filter.completedMainTasks) ? { _id: "e1" } : null));
  eventModel.findOneAndUpdate.mockImplementation(async (filter: { completedMainPhases?: { $ne: number }; completedMainTasks?: { $ne: string } }) => {
    if (filter.completedMainTasks) {
      const key = filter.completedMainTasks.$ne;
      if (src.achieved.includes(key)) return null;
      src.achieved.push(key);
    }
    return { _id: "e1" };
  });
});

describe("computeEventMainTaskStatuses", () => {
  it("sem avaliação enviada nem relatório: responses e report ficam false", async () => {
    const { taskStatuses } = await computeEventMainTaskStatuses(baseEvent() as never);
    expect(taskStatuses.responses).toBe(false);
    expect(taskStatuses.report).toBe(false);
    expect(taskStatuses.closed).toBe(false);
  });

  it("≥1 avaliação enviada ⇒ responses; ≥1 relatório gerado ⇒ report", async () => {
    src.completedEvaluations = 2;
    src.hasReport = true;
    const { taskStatuses } = await computeEventMainTaskStatuses(baseEvent() as never);
    expect(taskStatuses.responses).toBe(true);
    expect(taskStatuses.report).toBe(true);
  });

  it("evento encerrado ⇒ closed; o progresso reflete as 9 tarefas", async () => {
    src.completedEvaluations = 1;
    src.hasReport = true;
    const { taskStatuses, progress } = await computeEventMainTaskStatuses(baseEvent({ status: "completed" }) as never);
    expect(taskStatuses.closed).toBe(true);
    expect(progress).toBe(100);
  });

  it("encerrado sem relatório: 8/9 (89%) — o relatório é o que falta", async () => {
    src.completedEvaluations = 1;
    const { progress } = await computeEventMainTaskStatuses(baseEvent({ status: "completed" }) as never);
    expect(progress).toBe(89);
  });
});

describe("checkAndNotifyMainTaskProgress (conquistas)", () => {
  it("encerrar o evento celebra a tarefa \"closed\" uma única vez", async () => {
    src.completedEvaluations = 1;
    src.event = baseEvent({ status: "completed" });

    await checkAndNotifyMainTaskProgress("e1", "uid-1");
    await checkAndNotifyMainTaskProgress("e1", "uid-1"); // repetição: nada novo

    const emitted = vi.mocked(emitEventMainTaskSocket).mock.calls.filter(([, type, , payload]) => type === "main_task_completed" && (payload as { key: string }).key === "closed");
    expect(emitted).toHaveLength(1);
  });

  describe("promoção encerrado → concluído", () => {
    const allDone = (status: string) => {
      src.completedEvaluations = 1;
      src.hasReport = true;
      src.event = baseEvent({ status });
    };

    it("encerrado com as 9 tarefas feitas vira concluído (uma transição + socket \"completed\")", async () => {
      allDone("closed");
      await checkAndNotifyMainTaskProgress("e1", "uid-1");
      expect(lifecycle.transitionToCompleted).toHaveBeenCalledWith("e1");
      expect(emitEventLifecycleSocket).toHaveBeenCalledWith(expect.anything(), "completed", "system");
    });

    it("promove mesmo quando nenhuma conquista é nova (tudo já registrado)", async () => {
      allDone("closed");
      eventModel.findOneAndUpdate.mockResolvedValue(null); // nenhuma chave/fase nova
      await checkAndNotifyMainTaskProgress("e1", "uid-1");
      expect(lifecycle.transitionToCompleted).toHaveBeenCalledTimes(1);
    });

    it("encerrado com tarefa pendente (sem relatório) continua encerrado", async () => {
      allDone("closed");
      src.hasReport = false;
      await checkAndNotifyMainTaskProgress("e1", "uid-1");
      expect(lifecycle.transitionToCompleted).not.toHaveBeenCalled();
    });

    it.each(["in_progress", "completed"])("evento %s nunca é promovido", async (status) => {
      allDone(status);
      await checkAndNotifyMainTaskProgress("e1", "uid-1");
      expect(lifecycle.transitionToCompleted).not.toHaveBeenCalled();
    });

    it("quem perde a corrida (CAS devolve null) não emite socket", async () => {
      allDone("closed");
      lifecycle.transitionToCompleted.mockResolvedValueOnce(null as never);
      await checkAndNotifyMainTaskProgress("e1", "uid-1");
      expect(emitEventLifecycleSocket).not.toHaveBeenCalled();
    });
  });

  it("nunca lança (best-effort)", async () => {
    src.event = null;
    eventModel.findOneAndUpdate.mockRejectedValue(new Error("mongo caiu"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(checkAndNotifyMainTaskProgress("e1", "uid-1")).resolves.toBeUndefined();
    spy.mockRestore();
  });
});

describe("checkMainTaskProgressIfPending (guard barato dos caminhos quentes)", () => {
  it("conquista já registrada ⇒ não recalcula nada (nem carrega o evento)", async () => {
    src.achieved = ["responses"];
    await checkMainTaskProgressIfPending("e1", "responses", "uid-1");
    expect(eventModel.exists).toHaveBeenCalledWith({ _id: "e1", completedMainTasks: "responses" });
    expect(eventModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("conquista pendente ⇒ faz a verificação completa e celebra", async () => {
    src.completedEvaluations = 1;
    await checkMainTaskProgressIfPending("e1", "responses", "uid-1");
    const keys = vi.mocked(emitEventMainTaskSocket).mock.calls.filter(([, type]) => type === "main_task_completed").map(([, , , payload]) => (payload as { key: string }).key);
    expect(keys).toContain("responses");
  });

  it("sem eventId (avaliação de apresentação) ⇒ no-op", async () => {
    await checkMainTaskProgressIfPending(null, "responses", "uid-1");
    await checkMainTaskProgressIfPending(undefined, "report", null);
    expect(eventModel.exists).not.toHaveBeenCalled();
  });

  it("falha na consulta do guard não lança nem segue para o cálculo pesado", async () => {
    eventModel.exists.mockRejectedValue(new Error("mongo caiu"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(checkMainTaskProgressIfPending("e1", "report", null)).resolves.toBeUndefined();
    expect(eventModel.findOneAndUpdate).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
