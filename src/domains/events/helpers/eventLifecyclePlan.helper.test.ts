import { describe, expect, it } from "vitest";
import {
  ENDING_SOON_LEAD_MS,
  REMINDER_1H_LEAD_MS,
  REMINDER_24H_LEAD_MS,
  SWEEPER_GRACE_MS,
  SWEEPER_MAX_ATTEMPTS,
  SWEEPER_RETRY_BACKOFF_MS,
  canSweeperRetry,
  describeLifecycleActions,
  detectDueTransition,
  getScheduledEndAt,
  hasPendingEndEffects,
  hasPendingStartEffects,
  isEventSchedulable,
  isJobStale,
  lifecycleJobId,
  planLifecycleJobs,
  type LifecycleEventSnapshot,
} from "./eventLifecyclePlan.helper";

const HOUR = 3_600_000;
const MIN = 60_000;
const NOW = new Date("2026-10-10T12:00:00.000Z");
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs);

const upcoming = (over: Partial<LifecycleEventSnapshot> = {}): LifecycleEventSnapshot => ({
  status: "upcoming",
  isPublished: true,
  effectiveStartAt: at(48 * HOUR),
  effectiveEndAt: at(56 * HOUR),
  ...over,
});
const inProgress = (over: Partial<LifecycleEventSnapshot> = {}): LifecycleEventSnapshot => ({
  status: "in_progress",
  isPublished: true,
  effectiveStartAt: at(-2 * HOUR),
  effectiveEndAt: at(6 * HOUR),
  ...over,
});

describe("getScheduledEndAt", () => {
  it("usa o fim do período quando não há prorrogação", () => {
    expect(getScheduledEndAt(upcoming())?.getTime()).toBe(at(56 * HOUR).getTime());
  });
  it("usa o fim prorrogado quando é posterior", () => {
    const event = upcoming({ extendedEndAt: at(60 * HOUR) });
    expect(getScheduledEndAt(event)?.getTime()).toBe(at(60 * HOUR).getTime());
  });
  it("ignora prorrogação anterior ao período (prorrogar nunca encurta)", () => {
    const event = upcoming({ extendedEndAt: at(50 * HOUR) });
    expect(getScheduledEndAt(event)?.getTime()).toBe(at(56 * HOUR).getTime());
  });
  it("aceita datas em ISO string", () => {
    const event = upcoming({ effectiveEndAt: at(56 * HOUR).toISOString() });
    expect(getScheduledEndAt(event)?.getTime()).toBe(at(56 * HOUR).getTime());
  });
  it("sem nenhuma data devolve null", () => {
    expect(getScheduledEndAt({})).toBeNull();
  });
});

describe("isEventSchedulable", () => {
  it.each([
    ["rascunho", { status: "draft" }],
    ["encerrado", { status: "completed" }],
    ["cancelado", { status: "cancelled" }],
    ["despublicado", { isPublished: false }],
    ["arquivado", { isArchived: true }],
    ["removido", { isDeleted: true }],
  ])("%s não é agendável", (_label, over) => {
    expect(isEventSchedulable(upcoming(over as Partial<LifecycleEventSnapshot>))).toBe(false);
  });
  it("upcoming e in_progress publicados são agendáveis", () => {
    expect(isEventSchedulable(upcoming())).toBe(true);
    expect(isEventSchedulable(inProgress())).toBe(true);
  });
});

describe("planLifecycleJobs", () => {
  it("evento futuro distante: end PRIMEIRO, depois start, lembretes e ending-soon", () => {
    const plan = planLifecycleJobs("e1", upcoming(), NOW);
    expect(plan.map((j) => j.kind)).toEqual([
      "event-end",
      "event-start",
      "event-reminder-24h",
      "event-reminder-1h",
      "event-ending-soon",
    ]);
    expect(plan[0].jobId).toBe(lifecycleJobId("event-end", "e1"));
  });

  it("calcula os horários de cada job a partir do início/fim", () => {
    const plan = Object.fromEntries(planLifecycleJobs("e1", upcoming(), NOW).map((j) => [j.kind, j]));
    const start = at(48 * HOUR).getTime();
    const end = at(56 * HOUR).getTime();
    expect(plan["event-start"].runAt.getTime()).toBe(start);
    expect(plan["event-reminder-24h"].runAt.getTime()).toBe(start - REMINDER_24H_LEAD_MS);
    expect(plan["event-reminder-1h"].runAt.getTime()).toBe(start - REMINDER_1H_LEAD_MS);
    expect(plan["event-end"].runAt.getTime()).toBe(end);
    expect(plan["event-ending-soon"].runAt.getTime()).toBe(end - ENDING_SOON_LEAD_MS);
  });

  it("scheduledFor: início para start/lembretes, fim para end/ending-soon", () => {
    const plan = Object.fromEntries(planLifecycleJobs("e1", upcoming(), NOW).map((j) => [j.kind, j]));
    const start = at(48 * HOUR).getTime();
    const end = at(56 * HOUR).getTime();
    expect(plan["event-start"].scheduledFor.getTime()).toBe(start);
    expect(plan["event-reminder-24h"].scheduledFor.getTime()).toBe(start);
    expect(plan["event-reminder-1h"].scheduledFor.getTime()).toBe(start);
    expect(plan["event-end"].scheduledFor.getTime()).toBe(end);
    expect(plan["event-ending-soon"].scheduledFor.getTime()).toBe(end);
  });

  it("pula lembretes cujo horário já passou", () => {
    const soon = upcoming({ effectiveStartAt: at(30 * MIN), effectiveEndAt: at(5 * HOUR) });
    expect(planLifecycleJobs("e1", soon, NOW).map((j) => j.kind)).toEqual([
      "event-end",
      "event-start",
      "event-ending-soon",
    ]);
    const in3h = upcoming({ effectiveStartAt: at(3 * HOUR), effectiveEndAt: at(5 * HOUR) });
    expect(planLifecycleJobs("e1", in3h, NOW).map((j) => j.kind)).toContain("event-reminder-1h");
    expect(planLifecycleJobs("e1", in3h, NOW).map((j) => j.kind)).not.toContain("event-reminder-24h");
  });

  it("início no passado: event-start entra (dispara já) e sem lembretes", () => {
    const late = upcoming({ effectiveStartAt: at(-10 * MIN), effectiveEndAt: at(3 * HOUR) });
    const plan = planLifecycleJobs("e1", late, NOW);
    expect(plan.map((j) => j.kind)).toEqual(["event-end", "event-start", "event-ending-soon"]);
    expect(plan[1].runAt.getTime()).toBeLessThan(NOW.getTime());
  });

  it("in_progress: só end (+ ending-soon); sem start nem lembretes", () => {
    expect(planLifecycleJobs("e1", inProgress(), NOW).map((j) => j.kind)).toEqual(["event-end", "event-ending-soon"]);
  });

  it("prorrogação desloca end e ending-soon", () => {
    const extended = inProgress({ extendedEndAt: at(10 * HOUR) });
    const plan = Object.fromEntries(planLifecycleJobs("e1", extended, NOW).map((j) => [j.kind, j]));
    expect(plan["event-end"].runAt.getTime()).toBe(at(10 * HOUR).getTime());
    expect(plan["event-ending-soon"].runAt.getTime()).toBe(at(10 * HOUR).getTime() - ENDING_SOON_LEAD_MS);
  });

  it("ending-soon não existe quando falta menos de 30 min ou o evento é mais curto que isso", () => {
    const nearEnd = inProgress({ effectiveEndAt: at(10 * MIN) });
    expect(planLifecycleJobs("e1", nearEnd, NOW).map((j) => j.kind)).toEqual(["event-end"]);
    const tiny = upcoming({ effectiveStartAt: at(3 * HOUR), effectiveEndAt: at(3 * HOUR + 20 * MIN) });
    expect(planLifecycleJobs("e1", tiny, NOW).map((j) => j.kind)).not.toContain("event-ending-soon");
  });

  it("fim já passado ainda gera event-end (o serviço encadeia start→complete)", () => {
    const overdue = upcoming({ effectiveStartAt: at(-5 * HOUR), effectiveEndAt: at(-1 * HOUR) });
    const plan = planLifecycleJobs("e1", overdue, NOW);
    expect(plan[0].kind).toBe("event-end");
    expect(plan[0].runAt.getTime()).toBeLessThan(NOW.getTime());
  });

  it("evento não agendável ou sem datas não gera jobs", () => {
    expect(planLifecycleJobs("e1", upcoming({ isArchived: true }), NOW)).toEqual([]);
    expect(planLifecycleJobs("e1", upcoming({ status: "completed" }), NOW)).toEqual([]);
    expect(planLifecycleJobs("e1", upcoming({ effectiveEndAt: null }), NOW)).toEqual([]);
    expect(planLifecycleJobs("e1", upcoming({ effectiveStartAt: null }), NOW)).toEqual([]);
  });
});

describe("isJobStale", () => {
  it("end com horário diferente do fim atual (prorrogado) é velho", () => {
    const original = at(6 * HOUR);
    const extended = inProgress({ extendedEndAt: at(9 * HOUR) });
    expect(isJobStale("event-end", original, extended)).toBe(true);
    expect(isJobStale("event-ending-soon", original, extended)).toBe(true);
  });
  it("end com o horário atual não é velho (tolera diferença de relógio)", () => {
    expect(isJobStale("event-end", at(6 * HOUR), inProgress())).toBe(false);
    expect(isJobStale("event-end", new Date(at(6 * HOUR).getTime() + 1500), inProgress())).toBe(false);
    expect(isJobStale("event-end", new Date(at(6 * HOUR).getTime() + 5000), inProgress())).toBe(true);
  });
  it("start/lembretes comparam com o início", () => {
    expect(isJobStale("event-start", at(48 * HOUR), upcoming())).toBe(false);
    expect(isJobStale("event-reminder-1h", at(40 * HOUR), upcoming())).toBe(true);
  });
  it("job legado sem horário no payload não é considerado velho", () => {
    expect(isJobStale("event-end", undefined, inProgress())).toBe(false);
  });
  it("evento sem o horário correspondente deixa o job velho", () => {
    expect(isJobStale("event-end", at(6 * HOUR), inProgress({ effectiveEndAt: null }))).toBe(true);
  });
});

describe("detectDueTransition", () => {
  it("upcoming com início vencido → start", () => {
    const e = upcoming({ effectiveStartAt: at(-5 * MIN), effectiveEndAt: at(2 * HOUR) });
    expect(detectDueTransition(e, NOW)).toBe("start");
  });
  it("upcoming com fim também vencido → complete (encadeia)", () => {
    const e = upcoming({ effectiveStartAt: at(-5 * HOUR), effectiveEndAt: at(-1 * HOUR) });
    expect(detectDueTransition(e, NOW)).toBe("complete");
  });
  it("in_progress com fim vencido → complete; com fim futuro → nada", () => {
    expect(detectDueTransition(inProgress({ effectiveEndAt: at(-1 * MIN) }), NOW)).toBe("complete");
    expect(detectDueTransition(inProgress(), NOW)).toBeNull();
  });
  it("prorrogação adia o complete", () => {
    const e = inProgress({ effectiveEndAt: at(-1 * HOUR), extendedEndAt: at(1 * HOUR) });
    expect(detectDueTransition(e, NOW)).toBeNull();
  });
  it("a folga do reconciliador adia a transição", () => {
    const e = inProgress({ effectiveEndAt: at(-10_000) });
    expect(detectDueTransition(e, NOW, 0)).toBe("complete");
    expect(detectDueTransition(e, NOW, SWEEPER_GRACE_MS)).toBeNull();
  });
  it("evento arquivado/despublicado/encerrado nunca tem transição devida", () => {
    const overdue = { effectiveStartAt: at(-5 * HOUR), effectiveEndAt: at(-1 * HOUR) };
    expect(detectDueTransition(upcoming({ ...overdue, isArchived: true }), NOW)).toBeNull();
    expect(detectDueTransition(upcoming({ ...overdue, isPublished: false }), NOW)).toBeNull();
    expect(detectDueTransition(upcoming({ ...overdue, status: "completed" }), NOW)).toBeNull();
    expect(detectDueTransition(upcoming({ ...overdue, status: "cancelled" }), NOW)).toBeNull();
  });
});

describe("efeitos pendentes", () => {
  it("início: in_progress com actualStartAt antigo e sem marcador", () => {
    const e = inProgress({ actualStartAt: at(-10 * MIN) });
    expect(hasPendingStartEffects(e, NOW)).toBe(true);
  });
  it("início: não conta se o marcador existe, se é recente ou se é evento legado (sem actualStartAt)", () => {
    expect(hasPendingStartEffects(inProgress({ actualStartAt: at(-10 * MIN), lifecycle: { startEffectsDoneAt: at(-9 * MIN) } }), NOW)).toBe(false);
    expect(hasPendingStartEffects(inProgress({ actualStartAt: at(-30_000) }), NOW)).toBe(false);
    expect(hasPendingStartEffects(inProgress(), NOW)).toBe(false);
  });
  it("fim: completed com actualEndAt antigo e sem marcador", () => {
    const e = inProgress({ status: "completed", actualEndAt: at(-10 * MIN) });
    expect(hasPendingEndEffects(e, NOW)).toBe(true);
    expect(hasPendingEndEffects({ ...e, lifecycle: { endEffectsDoneAt: at(-9 * MIN) } }, NOW)).toBe(false);
    expect(hasPendingEndEffects({ ...e, actualEndAt: null }, NOW)).toBe(false);
  });
  it("evento arquivado não tem efeitos pendentes", () => {
    expect(hasPendingStartEffects(inProgress({ actualStartAt: at(-10 * MIN), isArchived: true }), NOW)).toBe(false);
  });
});

describe("canSweeperRetry", () => {
  it("sem erro registrado pode tentar", () => {
    expect(canSweeperRetry(inProgress(), NOW)).toBe(true);
  });
  it("espera o intervalo entre tentativas", () => {
    const recent = inProgress({ lifecycle: { lastTransitionError: { attempts: 1, at: at(-1 * MIN) } } });
    const old = inProgress({ lifecycle: { lastTransitionError: { attempts: 1, at: at(-(SWEEPER_RETRY_BACKOFF_MS + MIN)) } } });
    expect(canSweeperRetry(recent, NOW)).toBe(false);
    expect(canSweeperRetry(old, NOW)).toBe(true);
  });
  it("desiste depois do máximo de tentativas", () => {
    const exhausted = inProgress({
      lifecycle: { lastTransitionError: { attempts: SWEEPER_MAX_ATTEMPTS, at: at(-24 * HOUR) } },
    });
    expect(canSweeperRetry(exhausted, NOW)).toBe(false);
  });
});

describe("describeLifecycleActions", () => {
  it("upcoming: iniciar/estender/cancelar; não encerrar", () => {
    expect(describeLifecycleActions(upcoming())).toEqual({ canStart: true, canComplete: false, canExtend: true, canCancel: true });
  });
  it("in_progress: encerrar/estender/cancelar; não iniciar", () => {
    expect(describeLifecycleActions(inProgress())).toEqual({ canStart: false, canComplete: true, canExtend: true, canCancel: true });
  });
  it("rascunho (ou sem status legado) só pode ser cancelado", () => {
    expect(describeLifecycleActions({ status: "draft", isPublished: false })).toEqual({ canStart: false, canComplete: false, canExtend: false, canCancel: true });
    expect(describeLifecycleActions({ isPublished: false }).canCancel).toBe(true);
  });
  it("encerrado, cancelado e arquivado não permitem ação", () => {
    const none = { canStart: false, canComplete: false, canExtend: false, canCancel: false };
    expect(describeLifecycleActions(upcoming({ status: "completed" }))).toEqual(none);
    expect(describeLifecycleActions(upcoming({ status: "cancelled" }))).toEqual(none);
    expect(describeLifecycleActions(upcoming({ isArchived: true }))).toEqual(none);
  });
});
