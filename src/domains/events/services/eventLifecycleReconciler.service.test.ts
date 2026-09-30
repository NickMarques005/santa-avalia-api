import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * O reconciliador é a rede de segurança do agendador: o que o BullMQ perdeu (job sumiu, API fora do ar, Redis
 * reiniciou) ele executa/recria a partir do Mongo. Aqui o Mongo, o Redis e o serviço de transição são simulados
 * para provar QUEM ele aciona, QUANDO desiste e que uma falha não derruba a varredura.
 */

const finders = vi.hoisted(() => ({
  findInProgressEndedBefore: vi.fn(),
  findUpcomingStartedBefore: vi.fn(),
  findInProgressWithoutStartEffects: vi.fn(),
  findCompletedWithoutEndEffects: vi.fn(),
  findEventsForJobHealing: vi.fn(),
}));
const transitions = vi.hoisted(() => ({
  startEvent: vi.fn(),
  completeEvent: vi.fn(),
  recordTransitionFailure: vi.fn(),
}));
const jobs = vi.hoisted(() => ({
  findMissingLifecycleJobs: vi.fn(),
  syncEventLifecycleJobs: vi.fn(),
}));

vi.mock("@domains/events/repositories/eventLifecycle.repository", () => finders);
vi.mock("@domains/events/services/eventTransition.service", () => ({ EventTransitionService: transitions }));
vi.mock("@resources/queues/workers/system/eventScheduleLifecycle/eventScheduleLifecycle.job", () => jobs);

import { reconcileEventLifecycle } from "./eventLifecycleReconciler.service";

const NOW = new Date("2026-10-10T12:00:00.000Z");
const MIN = 60_000;
const HOUR = 60 * MIN;
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs);

const ev = (id: string, over: Record<string, unknown> = {}) => ({
  _id: id,
  status: "in_progress",
  isPublished: true,
  effectiveStartAt: at(-3 * HOUR),
  effectiveEndAt: at(3 * HOUR),
  lifecycle: {},
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  finders.findInProgressEndedBefore.mockResolvedValue([]);
  finders.findUpcomingStartedBefore.mockResolvedValue([]);
  finders.findInProgressWithoutStartEffects.mockResolvedValue([]);
  finders.findCompletedWithoutEndEffects.mockResolvedValue([]);
  finders.findEventsForJobHealing.mockResolvedValue([]);
  transitions.startEvent.mockResolvedValue({ transitioned: true });
  transitions.completeEvent.mockResolvedValue({ transitioned: true });
  transitions.recordTransitionFailure.mockResolvedValue(undefined);
  jobs.findMissingLifecycleJobs.mockResolvedValue([]);
  jobs.syncEventLifecycleJobs.mockResolvedValue([]);
});

describe("transições vencidas", () => {
  it("inicia evento upcoming cujo início venceu (o job sumiu) — razão 'sweeper'", async () => {
    finders.findUpcomingStartedBefore.mockResolvedValue([
      ev("e1", { status: "upcoming", effectiveStartAt: at(-5 * MIN), effectiveEndAt: at(2 * HOUR) }),
    ]);

    const report = await reconcileEventLifecycle(NOW);

    expect(transitions.startEvent).toHaveBeenCalledWith("e1", { reason: "sweeper" });
    expect(transitions.completeEvent).not.toHaveBeenCalled();
    expect(report.started).toBe(1);
  });

  it("encerra evento in_progress cujo fim venceu", async () => {
    finders.findInProgressEndedBefore.mockResolvedValue([ev("e1", { effectiveEndAt: at(-5 * MIN) })]);

    const report = await reconcileEventLifecycle(NOW);

    expect(transitions.completeEvent).toHaveBeenCalledWith("e1", { reason: "sweeper" });
    expect(report.completed).toBe(1);
  });

  it("evento upcoming com início E fim vencidos vai direto para 'complete' (o serviço encadeia o início)", async () => {
    finders.findUpcomingStartedBefore.mockResolvedValue([
      ev("e1", { status: "upcoming", effectiveStartAt: at(-5 * HOUR), effectiveEndAt: at(-1 * HOUR) }),
    ]);

    await reconcileEventLifecycle(NOW);

    expect(transitions.completeEvent).toHaveBeenCalledTimes(1);
    expect(transitions.startEvent).not.toHaveBeenCalled();
  });

  it("respeita a folga: transição vencida há segundos ainda é do job preciso, não do reconciliador", async () => {
    finders.findInProgressEndedBefore.mockResolvedValue([ev("e1", { effectiveEndAt: at(-10_000) })]);

    await reconcileEventLifecycle(NOW);

    expect(transitions.completeEvent).not.toHaveBeenCalled();
  });

  it("prorrogação adia o vencimento", async () => {
    finders.findInProgressEndedBefore.mockResolvedValue([
      ev("e1", { effectiveEndAt: at(-1 * HOUR), extendedEndAt: at(1 * HOUR) }),
    ]);

    await reconcileEventLifecycle(NOW);

    expect(transitions.completeEvent).not.toHaveBeenCalled();
  });

  it("o mesmo evento em duas listas é tratado uma única vez", async () => {
    const event = ev("e1", { status: "upcoming", effectiveStartAt: at(-5 * HOUR), effectiveEndAt: at(-1 * HOUR) });
    finders.findInProgressEndedBefore.mockResolvedValue([event]);
    finders.findUpcomingStartedBefore.mockResolvedValue([event]);

    await reconcileEventLifecycle(NOW);

    expect(transitions.completeEvent).toHaveBeenCalledTimes(1);
  });
});

describe("falhas e desistência", () => {
  it("uma transição que falha é registrada e NÃO interrompe os demais eventos", async () => {
    finders.findInProgressEndedBefore.mockResolvedValue([
      ev("e1", { effectiveEndAt: at(-5 * MIN) }),
      ev("e2", { effectiveEndAt: at(-5 * MIN) }),
    ]);
    transitions.completeEvent.mockRejectedValueOnce(new Error("mongo caiu")).mockResolvedValueOnce({ transitioned: true });

    const report = await reconcileEventLifecycle(NOW);

    expect(transitions.recordTransitionFailure).toHaveBeenCalledWith("e1", "complete", expect.any(Error));
    expect(transitions.completeEvent).toHaveBeenCalledTimes(2);
    expect(report).toMatchObject({ failed: 1, completed: 1 });
  });

  it("não insiste: erro recente espera o backoff; erro antigo é retentado; tentativas esgotadas desistem", async () => {
    const withError = (attempts: number, minutesAgo: number) =>
      ev("e", {
        effectiveEndAt: at(-5 * MIN),
        lifecycle: { lastTransitionError: { kind: "complete", attempts, at: at(-minutesAgo * MIN) } },
      });

    finders.findInProgressEndedBefore.mockResolvedValue([{ ...withError(1, 1), _id: "recent" }]);
    await reconcileEventLifecycle(NOW);
    expect(transitions.completeEvent).not.toHaveBeenCalled();

    finders.findInProgressEndedBefore.mockResolvedValue([{ ...withError(2, 30), _id: "old" }]);
    await reconcileEventLifecycle(NOW);
    expect(transitions.completeEvent).toHaveBeenCalledWith("old", { reason: "sweeper" });

    transitions.completeEvent.mockClear();
    finders.findInProgressEndedBefore.mockResolvedValue([{ ...withError(10, 600), _id: "exhausted" }]);
    await reconcileEventLifecycle(NOW);
    expect(transitions.completeEvent).not.toHaveBeenCalled();
  });
});

describe("efeitos pendentes", () => {
  it("retoma os efeitos de início de um evento que virou in_progress mas não terminou o trabalho", async () => {
    finders.findInProgressWithoutStartEffects.mockResolvedValue([ev("e1", { actualStartAt: at(-10 * MIN) })]);
    transitions.startEvent.mockResolvedValue({ transitioned: false });

    const report = await reconcileEventLifecycle(NOW);

    expect(transitions.startEvent).toHaveBeenCalledWith("e1", { reason: "sweeper" });
    expect(report.effectsResumed).toBe(1);
  });

  it("não mexe em transição recém-feita (ainda dentro da janela do próprio job/retry)", async () => {
    finders.findInProgressWithoutStartEffects.mockResolvedValue([ev("e1", { actualStartAt: at(-30_000) })]);
    await reconcileEventLifecycle(NOW);
    expect(transitions.startEvent).not.toHaveBeenCalled();
  });

  it("retoma os efeitos finais de um evento encerrado sem o marcador", async () => {
    finders.findCompletedWithoutEndEffects.mockResolvedValue([ev("e1", { status: "completed", actualEndAt: at(-10 * MIN) })]);

    const report = await reconcileEventLifecycle(NOW);

    expect(transitions.completeEvent).toHaveBeenCalledWith("e1", { reason: "sweeper" });
    expect(report.effectsResumed).toBe(1);
  });

  it("evento já tratado na etapa 1 não é tratado de novo na etapa 2", async () => {
    const event = ev("e1", { effectiveEndAt: at(-5 * MIN), actualStartAt: at(-3 * HOUR) });
    finders.findInProgressEndedBefore.mockResolvedValue([event]);
    finders.findInProgressWithoutStartEffects.mockResolvedValue([event]);

    await reconcileEventLifecycle(NOW);

    expect(transitions.completeEvent).toHaveBeenCalledTimes(1);
    expect(transitions.startEvent).not.toHaveBeenCalled();
  });
});

describe("cura de jobs", () => {
  it("recria os jobs quando falta algum (Redis perdeu)", async () => {
    const event = ev("e1");
    finders.findEventsForJobHealing.mockResolvedValue([event]);
    jobs.findMissingLifecycleJobs.mockResolvedValue([{ kind: "event-end" }]);

    const report = await reconcileEventLifecycle(NOW);

    expect(jobs.syncEventLifecycleJobs).toHaveBeenCalledWith(event, NOW);
    expect(report.jobsHealed).toBe(1);
  });

  it("não mexe nos eventos cujos jobs estão todos no lugar", async () => {
    finders.findEventsForJobHealing.mockResolvedValue([ev("e1"), ev("e2")]);
    await reconcileEventLifecycle(NOW);
    expect(jobs.syncEventLifecycleJobs).not.toHaveBeenCalled();
  });

  it("falha ao conferir/recriar um evento não impede os outros", async () => {
    finders.findEventsForJobHealing.mockResolvedValue([ev("e1"), ev("e2")]);
    jobs.findMissingLifecycleJobs.mockRejectedValueOnce(new Error("redis fora")).mockResolvedValueOnce([{ kind: "event-end" }]);

    const report = await reconcileEventLifecycle(NOW);

    expect(jobs.syncEventLifecycleJobs).toHaveBeenCalledTimes(1);
    expect(report.jobsHealed).toBe(1);
  });
});

describe("varredura vazia", () => {
  it("sem nada a fazer devolve o relatório zerado", async () => {
    expect(await reconcileEventLifecycle(NOW)).toEqual({ started: 0, completed: 0, effectsResumed: 0, jobsHealed: 0, failed: 0 });
  });
});
