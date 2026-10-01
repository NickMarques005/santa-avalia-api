import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Testes do EventTransitionService com o Mongo SUBSTITUÍDO por um repositório em memória (mesmas garantias
 * atômicas: a transição só acontece se o estado de origem bate). O que se prova aqui é a lógica de ciclo de
 * vida — idempotência por marcador, retry após falha de efeito, job velho, encadeamento start→complete,
 * confirmação de pendências, cancelar/estender — sem Mongo/Redis.
 */

type FakeEvent = Record<string, any>;
const store = vi.hoisted(() => ({ event: null as FakeEvent | null }));

vi.mock("../repositories/eventLifecycle.repository", () => {
  const live = (e: FakeEvent) => e.isPublished === true && e.isArchived !== true && e.isDeleted !== true;
  const clone = () => {
    const copy = structuredClone(store.event);
    return copy ? { ...copy, toObject: () => copy } : null;
  };
  const end = (e: FakeEvent) => e.extendedEndAt ?? e.effectiveEndAt;
  return {
    findLifecycleSnapshotById: vi.fn(async () => (store.event ? structuredClone(store.event) : null)),
    transitionToInProgress: vi.fn(async (_id: string, now: Date) => {
      const e = store.event;
      if (!e || !live(e) || e.status !== "upcoming") return null;
      e.status = "in_progress";
      e.actualStartAt = now;
      return clone();
    }),
    transitionToCompleted: vi.fn(async (_id: string, now: Date) => {
      const e = store.event;
      if (!e || !live(e) || e.status !== "in_progress") return null;
      e.status = "completed";
      e.actualEndAt = now;
      return clone();
    }),
    transitionToCancelled: vi.fn(async (_id: string, now: Date, reason: string) => {
      const e = store.event;
      if (!e || e.isDeleted || ![undefined, null, "draft", "upcoming", "in_progress"].includes(e.status)) return null;
      e.status = "cancelled";
      e.lifecycle = { ...(e.lifecycle ?? {}), cancelledAt: now, cancelReason: reason };
      return clone();
    }),
    setExtendedEndAt: vi.fn(async (_id: string, x: { previousEndAt: Date; newEndAt: Date; reason: string; now: Date }) => {
      const e = store.event;
      if (!e || !live(e) || !["upcoming", "in_progress"].includes(e.status)) return null;
      if (new Date(end(e)).getTime() !== x.previousEndAt.getTime()) return null;
      e.extendedEndAt = x.newEndAt;
      e.lifecycle = { ...(e.lifecycle ?? {}), lastExtension: { previousEndAt: x.previousEndAt, newEndAt: x.newEndAt, reason: x.reason, at: x.now } };
      return clone();
    }),
    claimStartEffects: vi.fn(async (_id: string, now: Date) => {
      const e = store.event;
      if (!e || e.lifecycle?.startEffectsDoneAt) return null;
      e.lifecycle = { ...(e.lifecycle ?? {}), startEffectsDoneAt: now, lastTransitionError: null };
      return clone();
    }),
    claimEndEffects: vi.fn(async (_id: string, now: Date) => {
      const e = store.event;
      if (!e || e.lifecycle?.endEffectsDoneAt) return null;
      e.lifecycle = { ...(e.lifecycle ?? {}), endEffectsDoneAt: now, lastTransitionError: null };
      return clone();
    }),
    setTransitionError: vi.fn(async (_id: string, error: unknown) => {
      if (store.event) store.event.lifecycle = { ...(store.event.lifecycle ?? {}), lastTransitionError: error };
    }),
  };
});

vi.mock("../repositories/eventCore.repository", () => ({
  findEventById: vi.fn(async () => (store.event ? structuredClone(store.event) : null)),
}));
vi.mock("../helpers/emitEventLifecycleSocket.helper", () => ({ emitEventLifecycleSocket: vi.fn() }));
vi.mock("./eventProgress.service", () => ({ scheduleEventProgress: vi.fn() }));
vi.mock("@utils/helpers/user/resolveUserObjectId.helper", () => ({ resolveUserObjectId: vi.fn(async () => "oid-actor") }));
vi.mock("@domains/users/repositories/user.repository", () => ({ findUserByUid: vi.fn(async () => ({ name: "Organizadora" })) }));
vi.mock("@domains/activities/helpers/buildActivityActor.helper", () => ({
  buildActivityActor: vi.fn(() => ({ id: "actor-1", name: "Organizadora", avatarUrl: null })),
}));
vi.mock("@domains/activities/services/eventActivity.service", () => ({ recordEventActivity: vi.fn(async () => undefined) }));
vi.mock("@domains/evaluations/services/evaluation.service", () => ({
  bulkCreateEvaluationsForEvent: vi.fn(async () => ({ createdCount: 0 })),
  finalizeEventEvaluations: vi.fn(async () => ({ finalizedCount: 0 })),
}));
vi.mock("@domains/forms/services/form.services", () => ({ archivePublishedEventFormsService: vi.fn(async () => undefined) }));
vi.mock("@domains/reports/services/reportSchedule.service", () => ({
  triggerOnEventCompleteSchedulesService: vi.fn(async () => undefined),
}));
vi.mock("@resources/queues/workers/system/eventScheduleLifecycle/eventScheduleLifecycle.job", () => ({
  cancelEventLifecycleJobs: vi.fn(async () => undefined),
  syncEventLifecycleJobs: vi.fn(async () => []),
}));
vi.mock("./eventLifecycleNotifications.service", () => ({
  EventLifecycleNotifications: {
    notifyEventStarted: vi.fn(async () => undefined),
    notifyEventReminder: vi.fn(async () => undefined),
    notifyEventEndingSoon: vi.fn(async () => undefined),
    notifyEventCompleted: vi.fn(async () => undefined),
    notifyEventExtended: vi.fn(async () => undefined),
    notifyEventCancelled: vi.fn(async () => undefined),
    notifyLifecycleFailure: vi.fn(async () => undefined),
    summarizePendingEvaluations: vi.fn(async () => ({
      total: 0,
      byStatus: { scheduled: 0, available: 0, in_progress: 0, paused: 0 },
      evaluators: 0,
      perEvaluator: [],
    })),
  },
}));

import { bulkCreateEvaluationsForEvent, finalizeEventEvaluations } from "@domains/evaluations/services/evaluation.service";
import { archivePublishedEventFormsService } from "@domains/forms/services/form.services";
import { triggerOnEventCompleteSchedulesService } from "@domains/reports/services/reportSchedule.service";
import { cancelEventLifecycleJobs, syncEventLifecycleJobs } from "@resources/queues/workers/system/eventScheduleLifecycle/eventScheduleLifecycle.job";
import { emitEventLifecycleSocket } from "../helpers/emitEventLifecycleSocket.helper";
import { EventLifecycleNotifications } from "./eventLifecycleNotifications.service";
import { scheduleEventProgress } from "./eventProgress.service";
import {
  EVENT_HAS_PENDING_EVALUATIONS_CODE,
  MAX_EXTENSION_MS,
  cancelEvent,
  completeEvent,
  extendEvent,
  recordTransitionFailure,
  sendEndingSoonAlert,
  sendEventReminder,
  startEvent,
} from "./eventTransition.service";

const NOW = new Date("2026-10-10T12:00:00.000Z");
const MIN = 60_000;
const HOUR = 60 * MIN;
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs);

const makeEvent = (over: FakeEvent = {}): FakeEvent => ({
  _id: "e1",
  name: "Feira de Ciências",
  status: "upcoming",
  isPublished: true,
  organizerIds: ["org1"],
  memberIds: ["m1"],
  effectiveStartAt: at(-5 * MIN),
  effectiveEndAt: at(3 * HOUR),
  lifecycle: {},
  ...over,
});

const notifications = vi.mocked(EventLifecycleNotifications);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.clearAllMocks();
  store.event = makeEvent();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("startEvent (automático)", () => {
  it("vira in_progress, cria avaliações, reivindica o marcador e avisa uma única vez", async () => {
    const result = await startEvent("e1", { reason: "schedule" });

    expect(result.transitioned).toBe(true);
    expect(store.event!.status).toBe("in_progress");
    expect(store.event!.actualStartAt).toEqual(NOW);
    expect(store.event!.lifecycle.startEffectsDoneAt).toEqual(NOW);
    expect(bulkCreateEvaluationsForEvent).toHaveBeenCalledTimes(1);
    expect(notifications.notifyEventStarted).toHaveBeenCalledTimes(1);
    expect(notifications.notifyEventStarted).toHaveBeenCalledWith(expect.objectContaining({ id: "e1" }), expect.objectContaining({ manual: false }));
    expect(emitEventLifecycleSocket).toHaveBeenCalledWith(expect.anything(), "started", "system");
  });

  it("é idempotente: uma segunda execução (retry, reconciliador) não repete nada", async () => {
    await startEvent("e1", { reason: "schedule" });
    const again = await startEvent("e1", { reason: "sweeper" });

    expect(again.transitioned).toBe(false);
    expect(bulkCreateEvaluationsForEvent).toHaveBeenCalledTimes(1);
    expect(notifications.notifyEventStarted).toHaveBeenCalledTimes(1);
  });

  it("ainda não é hora → no-op e o evento continua upcoming", async () => {
    store.event = makeEvent({ effectiveStartAt: at(2 * HOUR), effectiveEndAt: at(5 * HOUR) });
    const result = await startEvent("e1", { reason: "schedule" });

    expect(result).toMatchObject({ transitioned: false, skipped: "not_due" });
    expect(store.event!.status).toBe("upcoming");
    expect(bulkCreateEvaluationsForEvent).not.toHaveBeenCalled();
  });

  it("job velho (horário do payload já não é o atual) vira no-op", async () => {
    const result = await startEvent("e1", { reason: "schedule", scheduledFor: at(-2 * HOUR).toISOString() });

    expect(result).toMatchObject({ transitioned: false, skipped: "stale" });
    expect(store.event!.status).toBe("upcoming");
  });

  it("job com o horário atual no payload executa normalmente", async () => {
    const result = await startEvent("e1", { reason: "schedule", scheduledFor: at(-5 * MIN).toISOString() });
    expect(result.transitioned).toBe(true);
  });

  it.each([
    ["arquivado", { isArchived: true }],
    ["despublicado", { isPublished: false }],
    ["removido", { isDeleted: true }],
    ["cancelado", { status: "cancelled" }],
    ["encerrado", { status: "completed" }],
  ])("evento %s: não faz nada", async (_label, over) => {
    store.event = makeEvent(over);
    const result = await startEvent("e1", { reason: "schedule" });
    expect(result).toMatchObject({ transitioned: false, skipped: "not_applicable" });
    expect(bulkCreateEvaluationsForEvent).not.toHaveBeenCalled();
  });

  it("evento inexistente: no-op", async () => {
    store.event = null;
    expect(await startEvent("e1", { reason: "schedule" })).toMatchObject({ skipped: "not_applicable" });
  });

  it("falha nos efeitos: propaga (BullMQ repete) e o retry RETOMA os efeitos mesmo com o status já mudado", async () => {
    vi.mocked(bulkCreateEvaluationsForEvent).mockRejectedValueOnce(new Error("mongo caiu"));

    await expect(startEvent("e1", { reason: "schedule" })).rejects.toThrow("mongo caiu");
    expect(store.event!.status).toBe("in_progress");
    expect(store.event!.lifecycle.startEffectsDoneAt).toBeUndefined();
    expect(notifications.notifyEventStarted).not.toHaveBeenCalled();

    const retry = await startEvent("e1", { reason: "schedule" });
    expect(retry.transitioned).toBe(false); // o status já tinha mudado na 1ª tentativa
    expect(bulkCreateEvaluationsForEvent).toHaveBeenCalledTimes(2);
    expect(store.event!.lifecycle.startEffectsDoneAt).toEqual(NOW);
    expect(notifications.notifyEventStarted).toHaveBeenCalledTimes(1);
  });

  it("retomada pelo reconciliador também ignora o relógio de início (evento iniciado antes do horário)", async () => {
    store.event = makeEvent({ status: "in_progress", actualStartAt: at(-10 * MIN), effectiveStartAt: at(2 * HOUR), effectiveEndAt: at(5 * HOUR) });
    await startEvent("e1", { reason: "sweeper" });
    expect(store.event!.lifecycle.startEffectsDoneAt).toEqual(NOW);
  });

  it("evento que já estava em andamento antes da Fase 2 (sem actualStartAt) não recebe aviso retroativo", async () => {
    store.event = makeEvent({ status: "in_progress" });
    await startEvent("e1", { reason: "sweeper" });
    expect(bulkCreateEvaluationsForEvent).not.toHaveBeenCalled();
    expect(notifications.notifyEventStarted).not.toHaveBeenCalled();
  });
});

describe("startEvent (manual)", () => {
  it("inicia antes do horário, grava o início real e avisa excluindo quem executou", async () => {
    store.event = makeEvent({ effectiveStartAt: at(2 * HOUR), effectiveEndAt: at(5 * HOUR) });
    const result = await startEvent("e1", { reason: "manual", actorUid: "uid-1" });

    expect(result.transitioned).toBe(true);
    expect(result.event?.status).toBe("in_progress");
    expect(store.event!.actualStartAt).toEqual(NOW);
    expect(notifications.notifyEventStarted).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ manual: true, excludeUserId: "oid-actor" }),
    );
  });

  it.each([
    ["já em andamento", { status: "in_progress" }],
    ["rascunho", { status: "draft", isPublished: false }],
    ["encerrado", { status: "completed" }],
    ["arquivado", { isArchived: true }],
  ])("recusa com 409 quando o evento está %s", async (_label, over) => {
    store.event = makeEvent(over);
    await expect(startEvent("e1", { reason: "manual", actorUid: "uid-1" })).rejects.toMatchObject({ statusCode: 409 });
    expect(bulkCreateEvaluationsForEvent).not.toHaveBeenCalled();
  });

  it("evento inexistente: 404", async () => {
    store.event = null;
    await expect(startEvent("e1", { reason: "manual" })).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("completeEvent (automático)", () => {
  beforeEach(() => {
    store.event = makeEvent({
      status: "in_progress",
      actualStartAt: at(-3 * HOUR),
      lifecycle: { startEffectsDoneAt: at(-3 * HOUR) },
      effectiveStartAt: at(-3 * HOUR),
      effectiveEndAt: at(-1 * MIN),
    });
  });

  it("roda os passos pré-encerramento, vira completed e dispara os efeitos finais uma única vez", async () => {
    const result = await completeEvent("e1", { reason: "schedule" });

    expect(result.transitioned).toBe(true);
    expect(store.event!.status).toBe("completed");
    expect(store.event!.actualEndAt).toEqual(NOW);
    expect(finalizeEventEvaluations).toHaveBeenCalledTimes(1);
    expect(archivePublishedEventFormsService).toHaveBeenCalledTimes(1);
    expect(triggerOnEventCompleteSchedulesService).toHaveBeenCalledTimes(1);
    expect(notifications.notifyEventCompleted).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ manual: false }));
    expect(emitEventLifecycleSocket).toHaveBeenCalledWith(expect.anything(), "completed", "system");

    // ordem: avaliações finalizadas → formulários arquivados → status → relatórios on_event_complete
    const finalizeOrder = vi.mocked(finalizeEventEvaluations).mock.invocationCallOrder[0];
    const archiveOrder = vi.mocked(archivePublishedEventFormsService).mock.invocationCallOrder[0];
    const reportOrder = vi.mocked(triggerOnEventCompleteSchedulesService).mock.invocationCallOrder[0];
    expect(finalizeOrder).toBeLessThan(archiveOrder);
    expect(archiveOrder).toBeLessThan(reportOrder);
  });

  it("é idempotente", async () => {
    await completeEvent("e1", { reason: "schedule" });
    const again = await completeEvent("e1", { reason: "sweeper" });

    expect(again.transitioned).toBe(false);
    expect(triggerOnEventCompleteSchedulesService).toHaveBeenCalledTimes(1);
    expect(notifications.notifyEventCompleted).toHaveBeenCalledTimes(1);
  });

  it("fim ainda no futuro → no-op", async () => {
    store.event!.effectiveEndAt = at(2 * HOUR);
    expect(await completeEvent("e1", { reason: "schedule" })).toMatchObject({ transitioned: false, skipped: "not_due" });
    expect(store.event!.status).toBe("in_progress");
  });

  it("prorrogação: o job do fim ORIGINAL vira no-op e o evento segue em andamento", async () => {
    const originalEnd = store.event!.effectiveEndAt as Date;
    store.event!.extendedEndAt = at(2 * HOUR);

    const result = await completeEvent("e1", { reason: "schedule", scheduledFor: originalEnd.toISOString() });

    expect(result).toMatchObject({ transitioned: false, skipped: "stale" });
    expect(store.event!.status).toBe("in_progress");
    expect(finalizeEventEvaluations).not.toHaveBeenCalled();
  });

  it("prorrogação: o reconciliador também espera o novo fim", async () => {
    store.event!.extendedEndAt = at(2 * HOUR);
    expect(await completeEvent("e1", { reason: "sweeper" })).toMatchObject({ skipped: "not_due" });
  });

  it("falha num passo pré-encerramento propaga e NÃO marca completed (o retry refaz os passos idempotentes)", async () => {
    vi.mocked(archivePublishedEventFormsService).mockRejectedValueOnce(new Error("falha ao arquivar"));

    await expect(completeEvent("e1", { reason: "schedule" })).rejects.toThrow("falha ao arquivar");
    expect(store.event!.status).toBe("in_progress");
    expect(triggerOnEventCompleteSchedulesService).not.toHaveBeenCalled();

    const retry = await completeEvent("e1", { reason: "schedule" });
    expect(retry.transitioned).toBe(true);
    expect(store.event!.status).toBe("completed");
  });

  it("retoma efeitos finais pendentes de um evento já encerrado (queda entre a transição e os efeitos)", async () => {
    store.event!.status = "completed";
    store.event!.actualEndAt = at(-10 * MIN);

    await completeEvent("e1", { reason: "sweeper" });

    expect(triggerOnEventCompleteSchedulesService).toHaveBeenCalledTimes(1);
    expect(store.event!.lifecycle.endEffectsDoneAt).toEqual(NOW);
    expect(finalizeEventEvaluations).not.toHaveBeenCalled(); // não refaz o que já foi feito
  });

  it("evento encerrado antes do horário (manual) também retoma efeitos, sem olhar o fim agendado", async () => {
    store.event!.status = "completed";
    store.event!.actualEndAt = at(-10 * MIN);
    store.event!.effectiveEndAt = at(5 * HOUR);

    await completeEvent("e1", { reason: "sweeper" });
    expect(store.event!.lifecycle.endEffectsDoneAt).toEqual(NOW);
  });

  it("evento encerrado antes da Fase 2 (sem actualEndAt) não dispara nada retroativamente", async () => {
    store.event!.status = "completed";
    await completeEvent("e1", { reason: "sweeper" });
    expect(triggerOnEventCompleteSchedulesService).not.toHaveBeenCalled();
    expect(notifications.notifyEventCompleted).not.toHaveBeenCalled();
  });

  it("início e fim vencidos com o evento ainda upcoming: encadeia start → complete (nunca pula o início)", async () => {
    store.event = makeEvent({ status: "upcoming", effectiveStartAt: at(-5 * HOUR), effectiveEndAt: at(-1 * HOUR) });

    const result = await completeEvent("e1", { reason: "schedule" });

    expect(result.transitioned).toBe(true);
    expect(store.event!.status).toBe("completed");
    expect(bulkCreateEvaluationsForEvent).toHaveBeenCalledTimes(1);
    expect(notifications.notifyEventStarted).toHaveBeenCalledTimes(1);
    const createOrder = vi.mocked(bulkCreateEvaluationsForEvent).mock.invocationCallOrder[0];
    const finalizeOrder = vi.mocked(finalizeEventEvaluations).mock.invocationCallOrder[0];
    expect(createOrder).toBeLessThan(finalizeOrder);
  });

  it("queda entre o início e seus efeitos: ao encerrar, refaz os efeitos de início antes de fechar", async () => {
    store.event!.lifecycle = {};
    store.event!.actualStartAt = at(-3 * HOUR);

    await completeEvent("e1", { reason: "schedule" });

    expect(bulkCreateEvaluationsForEvent).toHaveBeenCalledTimes(1);
    expect(store.event!.status).toBe("completed");
  });
});

describe("completeEvent (manual)", () => {
  beforeEach(() => {
    store.event = makeEvent({
      status: "in_progress",
      actualStartAt: at(-1 * HOUR),
      lifecycle: { startEffectsDoneAt: at(-1 * HOUR) },
      effectiveStartAt: at(-1 * HOUR),
      effectiveEndAt: at(3 * HOUR),
    });
  });
  const pending = {
    total: 3,
    byStatus: { scheduled: 1, available: 1, in_progress: 1, paused: 0 },
    evaluators: 2,
    perEvaluator: [],
  };

  it("sem avaliações abertas encerra direto, antes do fim previsto", async () => {
    const result = await completeEvent("e1", { reason: "manual", actorUid: "uid-1" });

    expect(result.transitioned).toBe(true);
    expect(result.event?.status).toBe("completed");
    expect(store.event!.actualEndAt).toEqual(NOW);
    expect(notifications.notifyEventCompleted).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ manual: true, excludeUserId: "oid-actor" }),
    );
  });

  it("com avaliações abertas exige confirmação: 409 com o resumo e NADA é alterado", async () => {
    notifications.summarizePendingEvaluations.mockResolvedValueOnce(pending);

    await expect(completeEvent("e1", { reason: "manual", actorUid: "uid-1" })).rejects.toMatchObject({
      statusCode: 409,
      code: EVENT_HAS_PENDING_EVALUATIONS_CODE,
      details: pending,
    });
    expect(store.event!.status).toBe("in_progress");
    expect(finalizeEventEvaluations).not.toHaveBeenCalled();
  });

  it("com a confirmação (acknowledgePending) encerra e anula as abertas", async () => {
    notifications.summarizePendingEvaluations.mockResolvedValueOnce(pending);

    const result = await completeEvent("e1", { reason: "manual", actorUid: "uid-1", acknowledgePending: true });

    expect(result.transitioned).toBe(true);
    expect(finalizeEventEvaluations).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["ainda não começou", { status: "upcoming" }],
    ["já encerrado", { status: "completed" }],
    ["cancelado", { status: "cancelled" }],
    ["arquivado", { isArchived: true }],
  ])("recusa com 409 quando o evento está %s", async (_label, over) => {
    store.event = { ...store.event!, ...over };
    await expect(completeEvent("e1", { reason: "manual", actorUid: "uid-1" })).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("cancelEvent", () => {
  it("cancela evento em andamento: cancela jobs, anula avaliações abertas e avisa os membros", async () => {
    store.event = makeEvent({ status: "in_progress", actualStartAt: at(-1 * HOUR) });

    const event = await cancelEvent("e1", { actorUid: "uid-1", reason: "Chuva forte" });

    expect(event.status).toBe("cancelled");
    expect(store.event!.lifecycle.cancelReason).toBe("Chuva forte");
    expect(cancelEventLifecycleJobs).toHaveBeenCalledWith("e1");
    expect(finalizeEventEvaluations).toHaveBeenCalledWith("e1");
    expect(notifications.notifyEventCancelled).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ reason: "Chuva forte", excludeUserId: "oid-actor" }),
    );
    expect(emitEventLifecycleSocket).toHaveBeenCalledWith(expect.anything(), "cancelled", "actor-1");
  });

  it("rascunho nunca publicado: cancela mas não incomoda os membros", async () => {
    store.event = makeEvent({ status: "draft", isPublished: false });

    await cancelEvent("e1", { actorUid: "uid-1", reason: "Desistimos" });

    expect(store.event!.status).toBe("cancelled");
    expect(notifications.notifyEventCancelled).not.toHaveBeenCalled();
  });

  it("falha ao cancelar jobs não falha o cancelamento (o status já vale e o job velho é no-op)", async () => {
    vi.mocked(cancelEventLifecycleJobs).mockRejectedValueOnce(new Error("redis fora"));
    const event = await cancelEvent("e1", { actorUid: "uid-1", reason: "Sem verba" });
    expect(event.status).toBe("cancelled");
  });

  it("um job que disparar depois do cancelamento é no-op", async () => {
    await cancelEvent("e1", { actorUid: "uid-1", reason: "Sem verba" });
    expect(await startEvent("e1", { reason: "schedule" })).toMatchObject({ skipped: "not_applicable" });
    expect(await completeEvent("e1", { reason: "schedule" })).toMatchObject({ skipped: "not_applicable" });
  });

  it.each([
    ["encerrado", { status: "completed" }],
    ["já cancelado", { status: "cancelled" }],
    ["arquivado", { isArchived: true }],
  ])("recusa com 409 quando o evento está %s", async (_label, over) => {
    store.event = makeEvent(over);
    await expect(cancelEvent("e1", { actorUid: "uid-1", reason: "Motivo" })).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("extendEvent", () => {
  beforeEach(() => {
    store.event = makeEvent({ status: "in_progress", actualStartAt: at(-1 * HOUR), effectiveStartAt: at(-1 * HOUR), effectiveEndAt: at(2 * HOUR) });
  });

  it("grava extendedEndAt, reagenda os jobs e avisa todos", async () => {
    const newEndAt = at(4 * HOUR);
    const event = await extendEvent("e1", { actorUid: "uid-1", newEndAt, reason: "Atraso na abertura" });

    expect(store.event!.extendedEndAt).toEqual(newEndAt);
    expect(store.event!.lifecycle.lastExtension).toMatchObject({ reason: "Atraso na abertura", newEndAt });
    expect(event.extendedEndAt).toBe(newEndAt.toISOString());
    expect(syncEventLifecycleJobs).toHaveBeenCalledTimes(1);
    expect(notifications.notifyEventExtended).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ newEndAt, reason: "Atraso na abertura", excludeUserId: "oid-actor" }),
    );
    expect(emitEventLifecycleSocket).toHaveBeenCalledWith(expect.anything(), "extended", "actor-1");
  });

  it("uma segunda prorrogação parte do fim já prorrogado", async () => {
    await extendEvent("e1", { actorUid: "uid-1", newEndAt: at(4 * HOUR), reason: "Primeira" });
    await expect(extendEvent("e1", { actorUid: "uid-1", newEndAt: at(3 * HOUR), reason: "Menor que a anterior" })).rejects.toMatchObject({ statusCode: 400 });
    await extendEvent("e1", { actorUid: "uid-1", newEndAt: at(5 * HOUR), reason: "Segunda" });
    expect(store.event!.extendedEndAt).toEqual(at(5 * HOUR));
  });

  it("a prorrogação vale mesmo se o reagendamento dos jobs falhar (o reconciliador cura)", async () => {
    vi.mocked(syncEventLifecycleJobs).mockRejectedValueOnce(new Error("redis fora"));
    const event = await extendEvent("e1", { actorUid: "uid-1", newEndAt: at(4 * HOUR), reason: "Mais tempo" });
    expect(event.extendedEndAt).toBe(at(4 * HOUR).toISOString());
  });

  it.each([
    ["no passado", () => at(-1 * HOUR)],
    ["igual ao fim atual", () => at(2 * HOUR)],
    ["antes do fim atual", () => at(1 * HOUR)],
    ["mais de 30 dias à frente", () => new Date(at(2 * HOUR).getTime() + MAX_EXTENSION_MS + MIN)],
    ["inválido", () => new Date("lixo")],
  ])("recusa novo fim %s (400)", async (_label, makeDate) => {
    await expect(extendEvent("e1", { actorUid: "uid-1", newEndAt: makeDate(), reason: "Motivo" })).rejects.toMatchObject({ statusCode: 400 });
    expect(store.event!.extendedEndAt).toBeUndefined();
  });

  it.each([
    ["encerrado", { status: "completed" }],
    ["cancelado", { status: "cancelled" }],
    ["rascunho", { status: "draft", isPublished: false }],
    ["arquivado", { isArchived: true }],
  ])("recusa com 409 quando o evento está %s", async (_label, over) => {
    store.event = { ...store.event!, ...over };
    await expect(extendEvent("e1", { actorUid: "uid-1", newEndAt: at(4 * HOUR), reason: "Motivo" })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("outro organizador mudou o fim no meio do caminho: 409 em vez de sobrescrever", async () => {
    const original = store.event!.effectiveEndAt;
    const { setExtendedEndAt } = await import("../repositories/eventLifecycle.repository");
    vi.mocked(setExtendedEndAt).mockImplementationOnce(async () => {
      store.event!.extendedEndAt = at(9 * HOUR); // concorrente ganhou
      return null;
    });
    await expect(extendEvent("e1", { actorUid: "uid-1", newEndAt: at(4 * HOUR), reason: "Motivo" })).rejects.toMatchObject({ statusCode: 409 });
    expect(store.event!.effectiveEndAt).toEqual(original);
  });
});

describe("recordTransitionFailure (#13)", () => {
  it("a primeira falha marca o evento, registra activity e avisa os organizadores", async () => {
    store.event = makeEvent({ status: "in_progress", actualStartAt: at(-10 * MIN) });

    await recordTransitionFailure("e1", "start", new Error("boom"));

    expect(store.event!.lifecycle.lastTransitionError).toMatchObject({ kind: "start", message: "boom", attempts: 1 });
    expect(notifications.notifyLifecycleFailure).toHaveBeenCalledTimes(1);
  });

  it("falhas seguintes só incrementam attempts, sem novo aviso", async () => {
    store.event = makeEvent({ status: "in_progress" });
    await recordTransitionFailure("e1", "complete", new Error("boom"));
    await recordTransitionFailure("e1", "complete", new Error("boom de novo"));

    expect(store.event!.lifecycle.lastTransitionError).toMatchObject({ kind: "complete", message: "boom de novo", attempts: 2 });
    expect(notifications.notifyLifecycleFailure).toHaveBeenCalledTimes(1);
  });

  it("um tipo de falha diferente recomeça a contagem", async () => {
    store.event = makeEvent({ status: "in_progress" });
    await recordTransitionFailure("e1", "start", new Error("a"));
    await recordTransitionFailure("e1", "complete", new Error("b"));
    expect(store.event!.lifecycle.lastTransitionError).toMatchObject({ kind: "complete", attempts: 1 });
    expect(notifications.notifyLifecycleFailure).toHaveBeenCalledTimes(2);
  });

  it("uma transição que conclui limpa o erro registrado", async () => {
    store.event = makeEvent({ status: "in_progress", actualStartAt: at(-10 * MIN) });
    await recordTransitionFailure("e1", "start", new Error("boom"));
    await startEvent("e1", { reason: "sweeper" });
    expect(store.event!.lifecycle.lastTransitionError).toBeNull();
  });
});

describe("lembretes e aviso de 'falta pouco'", () => {
  it("lembrete só sai com o evento upcoming e o início inalterado", async () => {
    store.event = makeEvent({ effectiveStartAt: at(1 * HOUR), effectiveEndAt: at(4 * HOUR) });
    const start = (store.event!.effectiveStartAt as Date).toISOString();

    expect(await sendEventReminder("e1", "1h", start)).toBe(true);
    expect(notifications.notifyEventReminder).toHaveBeenCalledWith(expect.anything(), "1h");

    notifications.notifyEventReminder.mockClear();
    expect(await sendEventReminder("e1", "24h", at(9 * HOUR).toISOString())).toBe(false); // início mudou
    expect(notifications.notifyEventReminder).not.toHaveBeenCalled();
  });

  it("lembrete é descartado se o evento já começou, foi arquivado ou cancelado", async () => {
    for (const over of [{ status: "in_progress" }, { isArchived: true }, { status: "cancelled" }]) {
      store.event = makeEvent({ effectiveStartAt: at(1 * HOUR), effectiveEndAt: at(4 * HOUR), ...over });
      expect(await sendEventReminder("e1", "1h")).toBe(false);
    }
    expect(notifications.notifyEventReminder).not.toHaveBeenCalled();
  });

  it("'falta pouco' só com o evento em andamento e o fim inalterado (prorrogação cancela o aviso velho)", async () => {
    store.event = makeEvent({ status: "in_progress", effectiveStartAt: at(-2 * HOUR), effectiveEndAt: at(40 * MIN) });
    const end = (store.event!.effectiveEndAt as Date).toISOString();

    expect(await sendEndingSoonAlert("e1", end)).toBe(true);
    expect(notifications.notifyEventEndingSoon).toHaveBeenCalledTimes(1);

    store.event!.extendedEndAt = at(3 * HOUR);
    expect(await sendEndingSoonAlert("e1", end)).toBe(false);
    expect(notifications.notifyEventEndingSoon).toHaveBeenCalledTimes(1);
  });

  it("'falta pouco' não sai para evento que ainda não começou", async () => {
    store.event = makeEvent({ status: "upcoming" });
    expect(await sendEndingSoonAlert("e1")).toBe(false);
  });
});

describe("painel do live: transições pedem o progresso agregado", () => {
  it("iniciar (start) pede o progresso do evento", async () => {
    await startEvent("e1", { reason: "schedule" });
    expect(scheduleEventProgress).toHaveBeenCalledWith("e1");
  });

  it("encerrar (complete) pede o progresso do evento", async () => {
    store.event = makeEvent({
      status: "in_progress",
      actualStartAt: at(-3 * HOUR),
      lifecycle: { startEffectsDoneAt: at(-3 * HOUR) },
      effectiveStartAt: at(-3 * HOUR),
      effectiveEndAt: at(-1 * MIN),
    });
    await completeEvent("e1", { reason: "schedule" });
    expect(scheduleEventProgress).toHaveBeenCalledWith("e1");
  });

  it("cancelar pede o progresso do evento", async () => {
    await cancelEvent("e1", { actorUid: "uid-1", reason: "Chuva forte" });
    expect(scheduleEventProgress).toHaveBeenCalledWith("e1");
  });

  it("estender o prazo não mexe nos contadores — não pede progresso", async () => {
    store.event = makeEvent({ status: "in_progress", actualStartAt: at(-HOUR), lifecycle: { startEffectsDoneAt: at(-HOUR) } });
    await extendEvent("e1", { actorUid: "uid-1", newEndAt: at(4 * HOUR), reason: "Atraso na montagem" });
    expect(scheduleEventProgress).not.toHaveBeenCalled();
  });

  it("transição que não aconteceu (no-op) não pede progresso", async () => {
    store.event = makeEvent({ effectiveStartAt: at(2 * HOUR), effectiveEndAt: at(5 * HOUR) });
    await startEvent("e1", { reason: "schedule" });
    expect(scheduleEventProgress).not.toHaveBeenCalled();
  });
});
