import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Avisos de avaliação ao avaliador (#14 a #17) com a fila SUBSTITUÍDA: prova gatilho, texto, `dedupeKey` e o contrato de
 * erro — #14/#17 são best-effort (engolem a falha); #15/#16 PROPAGAM (a varredura devolve o claim).
 */

const state = vi.hoisted(() => ({
  dispatched: [] as any[],
  fail: false,
  projectName: "Horta Solar" as string | null,
  projectLookupFails: false,
}));

vi.mock("@domains/notifications/services/notification.service", () => ({
  NotificationService: {
    dispatchNotification: vi.fn(async (data: unknown) => {
      if (state.fail) throw new Error("redis fora");
      state.dispatched.push(data);
    }),
  },
}));
vi.mock("@domains/projects/models/project.model", () => ({
  ProjectModel: {
    findById: vi.fn(() => ({
      select: () => ({
        lean: async () => {
          if (state.projectLookupFails) throw new Error("mongo oscilou");
          return state.projectName ? { name: state.projectName } : null;
        },
      }),
    })),
  },
}));
vi.mock("@domains/forms/models/form.model", () => ({
  FormModel: { findById: vi.fn(() => ({ select: () => ({ lean: async () => ({ title: "Rubrica" }) }) })) },
}));

import {
  notifyEvaluationReopened,
  notifyEvaluationScheduleChanged,
  notifyEvaluatorsUnassigned,
  notifyEvaluationsAssigned,
  notifyEvaluationsAvailable,
  notifyPendingEvaluations,
} from "./evaluationNotifications.service";

const NOW = new Date("2026-10-10T12:00:00.000Z");
const EVENT = { id: "e1", name: "Feira de Ciências" };
const ORIGINAL_BASE = process.env.FRONTEND_BASE_URL;

beforeEach(() => {
  state.dispatched = [];
  state.fail = false;
  state.projectName = "Horta Solar";
  state.projectLookupFails = false;
  process.env.FRONTEND_BASE_URL = "https://app.santa-avalia.test/";
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  process.env.FRONTEND_BASE_URL = ORIGINAL_BASE;
  vi.restoreAllMocks();
});

describe("#14 notifyEvaluationsAssigned", () => {
  it("um aviso por avaliador com gatilho evaluation_assigned, dedupeKey por projeto×avaliador e link da avaliação (1) ou da lista (várias)", async () => {
    await notifyEvaluationsAssigned({
      event: EVENT,
      projectId: "p1",
      evaluations: [
        { id: "ev1", evaluatorId: "u1" },
        { id: "ev2", evaluatorId: "u2" },
        { id: "ev3", evaluatorId: "u2" },
      ],
    });

    expect(state.dispatched).toHaveLength(2);
    const [first, second] = state.dispatched;
    expect(first).toMatchObject({
      userId: "u1",
      type: "event",
      trigger: "evaluation_assigned",
      title: "Nova avaliação para você",
      message: 'Você foi designado para avaliar **Horta Solar** em **Feira de Ciências**.',
      dedupeKey: "evaluation-assigned:e1:p1:u1",
      content: { eventId: "e1", eventName: "Feira de Ciências", redirectTo: "https://app.santa-avalia.test/app/avaliacoes/avaliar/ev1", metadata: { projectId: "p1", evaluationIds: ["ev1"] } },
    });
    expect(second).toMatchObject({
      userId: "u2",
      dedupeKey: "evaluation-assigned:e1:p1:u2",
      content: { redirectTo: "https://app.santa-avalia.test/app/avaliacoes", metadata: { evaluationIds: ["ev2", "ev3"] } },
    });
  });

  it("sem avaliações não faz nada; projeto sem nome cai para 'um projeto'", async () => {
    await notifyEvaluationsAssigned({ event: EVENT, projectId: "p1", evaluations: [] });
    expect(state.dispatched).toHaveLength(0);

    state.projectName = null;
    await notifyEvaluationsAssigned({ event: EVENT, projectId: "p1", evaluations: [{ id: "ev1", evaluatorId: "u1" }] });
    expect(state.dispatched[0].message).toContain('**um projeto**');
  });

  it("é best-effort: falha ao enfileirar NÃO lança (e uma falha não impede os outros avaliadores)", async () => {
    state.fail = true;

    await expect(
      notifyEvaluationsAssigned({ event: EVENT, projectId: "p1", evaluations: [{ id: "ev1", evaluatorId: "u1" }, { id: "ev2", evaluatorId: "u2" }] }),
    ).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });

  it("é best-effort também quando a montagem falha antes de enfileirar (ex.: Mongo oscilou ao ler o projeto): NÃO lança e nada é enviado", async () => {
    state.projectLookupFails = true;

    await expect(notifyEvaluationsAssigned({ event: EVENT, projectId: "p1", evaluations: [{ id: "ev1", evaluatorId: "u1" }] })).resolves.toBeUndefined();

    expect(state.dispatched).toHaveLength(0);
    expect(console.error).toHaveBeenCalled();
  });

  it("sem FRONTEND_BASE_URL o aviso sai sem redirectTo (o app resolve pelo metadata)", async () => {
    process.env.FRONTEND_BASE_URL = "";

    await notifyEvaluationsAssigned({ event: EVENT, projectId: "p1", evaluations: [{ id: "ev1", evaluatorId: "u1" }] });

    expect(state.dispatched[0].content.redirectTo).toBeUndefined();
    expect(state.dispatched[0].content.metadata.evaluationIds).toEqual(["ev1"]);
  });
});

describe("#15 notifyEvaluationsAvailable", () => {
  it("gatilho evaluation_available, texto com a contagem/sessão e dedupeKey pela 1ª avaliação do grupo", async () => {
    await notifyEvaluationsAvailable({ event: EVENT, evaluatorId: "u1", evaluationIds: ["ev1", "ev2"], sessionTitles: ["Manhã"] });

    expect(state.dispatched).toHaveLength(1);
    expect(state.dispatched[0]).toMatchObject({
      userId: "u1",
      type: "event",
      trigger: "evaluation_available",
      title: "Avaliações liberadas",
      message: '2 avaliações foram liberadas em **Feira de Ciências** (Manhã) — a sessão começou.',
      dedupeKey: "evaluation-available:e1:u1:ev1",
      content: { redirectTo: "https://app.santa-avalia.test/app/avaliacoes", metadata: { evaluationIds: ["ev1", "ev2"] } },
    });
  });

  it("uma avaliação só ⇒ link direto para ela", async () => {
    await notifyEvaluationsAvailable({ event: EVENT, evaluatorId: "u1", evaluationIds: ["ev1"] });

    expect(state.dispatched[0].content.redirectTo).toBe("https://app.santa-avalia.test/app/avaliacoes/avaliar/ev1");
    expect(state.dispatched[0].title).toBe("Avaliação liberada");
  });

  it("PROPAGA a falha de enfileirar (a varredura precisa devolver o claim)", async () => {
    state.fail = true;

    await expect(notifyEvaluationsAvailable({ event: EVENT, evaluatorId: "u1", evaluationIds: ["ev1"] })).rejects.toThrow("redis fora");
  });
});

describe("#16 notifyPendingEvaluations", () => {
  it("gatilho evaluation_pending_reminder e dedupeKey por avaliador×evento×DIA", async () => {
    await notifyPendingEvaluations({ event: EVENT, evaluatorId: "u1", count: 3, now: NOW });
    await notifyPendingEvaluations({ event: EVENT, evaluatorId: "u1", count: 3, now: new Date(NOW.getTime() + 60 * 60 * 1000) }); // mesma janela de 24 h
    await notifyPendingEvaluations({ event: EVENT, evaluatorId: "u1", count: 3, now: new Date(NOW.getTime() + 25 * 60 * 60 * 1000) }); // dia seguinte

    expect(state.dispatched[0]).toMatchObject({
      userId: "u1",
      trigger: "evaluation_pending_reminder",
      title: "Avaliações pendentes",
      message: 'Você tem 3 avaliações pendentes em **Feira de Ciências**.',
      content: { redirectTo: "https://app.santa-avalia.test/app/avaliacoes", metadata: { pendingCount: 3 } },
    });
    expect(state.dispatched[0].dedupeKey).toBe(state.dispatched[1].dedupeKey);
    expect(state.dispatched[2].dedupeKey).not.toBe(state.dispatched[0].dedupeKey);
    expect(state.dispatched[0].dedupeKey).toMatch(/^evaluation-pending:e1:u1:\d+$/);
  });

  it("PROPAGA a falha de enfileirar", async () => {
    state.fail = true;

    await expect(notifyPendingEvaluations({ event: EVENT, evaluatorId: "u1", count: 1, now: NOW })).rejects.toThrow("redis fora");
  });
});

describe("#17 notifyEvaluationReopened (best-effort)", () => {
  const evaluation = { id: "ev1", evaluatorId: "u1", projectId: "p1", formId: "f1" };

  it("avisa com gatilho evaluation_reopened e link da avaliação", async () => {
    await notifyEvaluationReopened({ evaluation, event: EVENT, reopenedAt: NOW });

    expect(state.dispatched[0]).toMatchObject({
      userId: "u1",
      trigger: "evaluation_reopened",
      dedupeKey: `evaluation-reopened:ev1:${NOW.getTime()}`,
      content: { redirectTo: "https://app.santa-avalia.test/app/avaliacoes/avaliar/ev1" },
    });
  });

  it("falha ao enfileirar não lança", async () => {
    state.fail = true;

    await expect(notifyEvaluationReopened({ evaluation, event: EVENT, reopenedAt: NOW })).resolves.toBeUndefined();
  });
});

describe("mudança de horário / designação removida (best-effort)", () => {
  it("horário: um aviso por avaliador, trigger evaluation_schedule_changed, link da avaliação quando é uma só", async () => {
    await notifyEvaluationScheduleChanged({
      event: EVENT,
      projectId: "p1",
      changes: [
        { evaluatorId: "u1", evaluationIds: ["ev1"], formattedMoment: "10/10 às 15:30" },
        { evaluatorId: "u2", evaluationIds: ["ev2", "ev3"], formattedMoment: null },
      ],
    });

    expect(state.dispatched).toHaveLength(2);
    expect(state.dispatched[0]).toMatchObject({
      userId: "u1",
      trigger: "evaluation_schedule_changed",
      title: "Horário da avaliação alterado",
      message: 'O horário da sua avaliação de **Horta Solar** em **Feira de Ciências** agora é 10/10 às 15:30.',
      content: { redirectTo: "https://app.santa-avalia.test/app/avaliacoes/avaliar/ev1" },
    });
    expect(state.dispatched[1].message).toContain("foi removido");
    expect(state.dispatched[1].content.redirectTo).toBe("https://app.santa-avalia.test/app/avaliacoes");
  });

  it("designação removida: trigger evaluation_unassigned para cada avaliador", async () => {
    await notifyEvaluatorsUnassigned({ event: EVENT, projectId: "p1", evaluatorIds: ["u1", "u2"] });

    expect(state.dispatched.map((d) => [d.userId, d.trigger])).toEqual([
      ["u1", "evaluation_unassigned"],
      ["u2", "evaluation_unassigned"],
    ]);
    expect(state.dispatched[0].message).toBe('Você não é mais avaliador(a) de **Horta Solar** em **Feira de Ciências**.');
  });

  it("lista vazia não avisa e falha ao enfileirar não lança", async () => {
    await notifyEvaluationScheduleChanged({ event: EVENT, projectId: "p1", changes: [] });
    await notifyEvaluatorsUnassigned({ event: EVENT, projectId: "p1", evaluatorIds: [] });
    expect(state.dispatched).toHaveLength(0);

    state.fail = true;
    await expect(notifyEvaluatorsUnassigned({ event: EVENT, projectId: "p1", evaluatorIds: ["u1"] })).resolves.toBeUndefined();
    await expect(
      notifyEvaluationScheduleChanged({ event: EVENT, projectId: "p1", changes: [{ evaluatorId: "u1", evaluationIds: ["ev1"], formattedMoment: null }] }),
    ).resolves.toBeUndefined();
  });
});
