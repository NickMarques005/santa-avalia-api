import { beforeEach, describe, expect, it, vi } from "vitest";

const EVENT_ID = "507f1f77bcf86cd799439011";
const m = vi.hoisted(() => ({
  findEventById: vi.fn(),
  publishEvent: vi.fn(),
  unpublishEvent: vi.fn(),
  computeEventReadiness: vi.fn(),
  syncEventLifecycleJobs: vi.fn(),
  cancelEventLifecycleJobs: vi.fn(),
  countByEventAndStatuses: vi.fn(),
  deleteByEventAndStatuses: vi.fn(),
}));

vi.mock("../repositories/eventCore.repository", () => ({ findEventById: m.findEventById }));
vi.mock("../repositories/eventLifecycle.repository", () => ({ publishEvent: m.publishEvent, unpublishEvent: m.unpublishEvent }));
vi.mock("./eventPublishReadiness.service", () => ({
  computeEventReadiness: m.computeEventReadiness,
  computePublishSchedule: () => ({ startsImmediately: true, scheduledStartAt: new Date() }),
}));
vi.mock("@resources/queues/workers/system/eventScheduleLifecycle/eventScheduleLifecycle.job", () => ({
  syncEventLifecycleJobs: m.syncEventLifecycleJobs,
  cancelEventLifecycleJobs: m.cancelEventLifecycleJobs,
}));
vi.mock("@domains/evaluations/repositories/evaluations.repository", () => ({
  EvaluationsRepository: { countByEventAndStatuses: m.countByEventAndStatuses, deleteByEventAndStatuses: m.deleteByEventAndStatuses },
}));
// Efeitos colaterais (activity, socket, notificações, tarefas) não fazem parte da regra.
vi.mock("./eventLifecycle.shared", () => ({
  EVENT_HAS_EVALUATIONS_CODE: "EVENT_HAS_EVALUATIONS",
  EVENT_NOT_READY_CODE: "EVENT_NOT_READY",
  notifyEventLifecycleChange: vi.fn(async () => undefined),
  notifyMembersOfLifecycleChange: vi.fn(async () => undefined),
}));
vi.mock("./eventMainTasks.service", () => ({ checkAndNotifyMainTaskProgress: vi.fn() }));
vi.mock("@utils/helpers/format/formatEntityId.helper", () => ({ default: (doc: any) => ({ ...doc, id: EVENT_ID }) }));

import { emergencyUnpublishEvent, publishEvent, unpublishEvent } from "./eventPublication.service";

const doc = (fields: Record<string, unknown>) => ({ ...fields, toObject: () => fields });
const readiness = (issues: { severity: string }[] = []) => ({ canPublish: !issues.some((i) => i.severity === "blocker"), issues });

beforeEach(() => {
  vi.clearAllMocks();
  m.findEventById.mockResolvedValue(doc({ status: "draft", isPublished: false, name: "Feira" }));
  m.computeEventReadiness.mockResolvedValue(readiness());
  m.publishEvent.mockResolvedValue(doc({ status: "draft", isPublished: true, name: "Feira" }));
  m.unpublishEvent.mockResolvedValue(doc({ status: "draft", isPublished: false, name: "Feira" }));
  m.syncEventLifecycleJobs.mockResolvedValue(undefined);
  m.countByEventAndStatuses.mockResolvedValue(0);
});

describe("publishEvent", () => {
  it("id inválido ⇒ 400; evento inexistente ⇒ 404", async () => {
    await expect(publishEvent("x", "u1")).rejects.toMatchObject({ statusCode: 400 });
    m.findEventById.mockResolvedValue(null);
    await expect(publishEvent(EVENT_ID, "u1")).rejects.toMatchObject({ statusCode: 404 });
  });

  it.each([
    [{ isArchived: true }, "EVENT_ARCHIVED"],
    [{ isPublished: true }, undefined],
    [{ status: "in_progress" }, undefined],
  ])("só rascunho não arquivado e não publicado pode publicar (%o)", async (over, code) => {
    m.findEventById.mockResolvedValue(doc({ status: "draft", isPublished: false, ...over }));
    await expect(publishEvent(EVENT_ID, "u1")).rejects.toMatchObject({ statusCode: 409, ...(code && { code }) });
    expect(m.publishEvent).not.toHaveBeenCalled();
  });

  it("pendência bloqueante ⇒ 422 EVENT_NOT_READY com o relatório e nada é publicado", async () => {
    const report = readiness([{ severity: "blocker" }, { severity: "warning" }]);
    m.computeEventReadiness.mockResolvedValue(report);
    await expect(publishEvent(EVENT_ID, "u1")).rejects.toMatchObject({ statusCode: 422, code: "EVENT_NOT_READY", details: report });
    expect(m.publishEvent).not.toHaveBeenCalled();
  });

  it("publica, agenda os jobs e devolve só os avisos não bloqueantes", async () => {
    m.computeEventReadiness.mockResolvedValue(readiness([{ severity: "warning" }]));
    const result = await publishEvent(EVENT_ID, "u1");
    expect(m.publishEvent).toHaveBeenCalledWith(EVENT_ID);
    expect(m.syncEventLifecycleJobs).toHaveBeenCalledOnce();
    expect(result.warnings).toEqual([{ severity: "warning" }]);
  });

  it("falha ao agendar o ciclo de vida desfaz a publicação (503 EVENT_SCHEDULE_FAILED)", async () => {
    m.syncEventLifecycleJobs.mockRejectedValue(new Error("redis fora"));
    await expect(publishEvent(EVENT_ID, "u1")).rejects.toMatchObject({ statusCode: 503, code: "EVENT_SCHEDULE_FAILED" });
    expect(m.unpublishEvent).toHaveBeenCalledWith(EVENT_ID);
    expect(m.cancelEventLifecycleJobs).toHaveBeenCalledWith(EVENT_ID);
  });
});

describe("unpublishEvent / emergencyUnpublishEvent", () => {
  it("evento em andamento não despublica (nem na emergência)", async () => {
    m.findEventById.mockResolvedValue(doc({ status: "in_progress", isPublished: true }));
    await expect(unpublishEvent(EVENT_ID, "u1")).rejects.toMatchObject({ code: "EVENT_IN_PROGRESS" });
    await expect(emergencyUnpublishEvent(EVENT_ID, "u1")).rejects.toMatchObject({ code: "EVENT_IN_PROGRESS" });
  });

  it.each(["completed", "closed", "cancelled"])("evento %s não despublica", async (status) => {
    m.findEventById.mockResolvedValue(doc({ status, isPublished: true }));
    await expect(unpublishEvent(EVENT_ID, "u1")).rejects.toMatchObject({ code: "EVENT_ALREADY_FINISHED" });
    expect(m.unpublishEvent).not.toHaveBeenCalled();
  });

  it("com avaliação iniciada só a emergência despublica", async () => {
    m.findEventById.mockResolvedValue(doc({ status: "draft", isPublished: true }));
    m.countByEventAndStatuses.mockResolvedValue(2);
    await expect(unpublishEvent(EVENT_ID, "u1")).rejects.toMatchObject({ code: "EVENT_HAS_EVALUATIONS", details: { startedEvaluations: 2 } });
    await expect(emergencyUnpublishEvent(EVENT_ID, "u1")).resolves.toBeDefined();
    expect(m.unpublishEvent).toHaveBeenCalledOnce();
  });

  it("despublicar cancela os jobs e descarta as avaliações pendentes; sem efeito ⇒ 409", async () => {
    m.findEventById.mockResolvedValue(doc({ status: "draft", isPublished: true }));
    await unpublishEvent(EVENT_ID, "u1");
    expect(m.cancelEventLifecycleJobs).toHaveBeenCalledWith(EVENT_ID);
    expect(m.deleteByEventAndStatuses).toHaveBeenCalledOnce();
    m.unpublishEvent.mockResolvedValue(null);
    await expect(unpublishEvent(EVENT_ID, "u1")).rejects.toMatchObject({ statusCode: 409 });
  });
});
