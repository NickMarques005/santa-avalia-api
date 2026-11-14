import { describe, expect, it } from "vitest";
import {
  PENDING_REMINDER_FIRST_DELAY_MS,
  PENDING_REMINDER_INTERVAL_MS,
  buildAssignedMessage,
  buildAvailableMessage,
  buildPendingReminderMessage,
  computeReminderCutoffs,
  groupByEvaluator,
  isReminderDue,
  reminderDayBucket,
} from "./evaluationReminder.helper";

const NOW = new Date("2026-10-10T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;

describe("regras de tempo do lembrete", () => {
  it("o lembrete é no máximo 1 por dia e só para avaliação com 3 h de existência", () => {
    expect(PENDING_REMINDER_INTERVAL_MS).toBe(24 * HOUR);
    expect(PENDING_REMINDER_FIRST_DELAY_MS).toBe(3 * HOUR);
  });

  it("os cortes saem de `agora`: criada até −3 h, último lembrete até −24 h", () => {
    const { createdBefore, remindedBefore } = computeReminderCutoffs(NOW);

    expect(createdBefore.toISOString()).toBe("2026-10-10T09:00:00.000Z");
    expect(remindedBefore.toISOString()).toBe("2026-10-09T12:00:00.000Z");
  });

  it("aceita atraso e intervalo customizados", () => {
    const { createdBefore, remindedBefore } = computeReminderCutoffs(NOW, { firstDelayMs: HOUR, intervalMs: 2 * HOUR });

    expect(createdBefore.toISOString()).toBe("2026-10-10T11:00:00.000Z");
    expect(remindedBefore.toISOString()).toBe("2026-10-10T10:00:00.000Z");
  });

  it.each([
    [null, true],
    [undefined, true],
    ["lixo", true],
    [new Date(NOW.getTime() - 25 * HOUR), true],
    [new Date(NOW.getTime() - 24 * HOUR), true], // exatamente 24 h já vale
    [new Date(NOW.getTime() - 23 * HOUR), false],
    [new Date(NOW.getTime() - 1000), false],
    [new Date(NOW.getTime() + HOUR), false], // marcador no futuro (relógio adiantado) não libera
  ])("isReminderDue(%s) ⇒ %s", (last, expected) => {
    expect(isReminderDue(last as any, NOW)).toBe(expected);
  });

  it("o bucket diário muda a cada 24 h e é estável dentro do dia", () => {
    const a = reminderDayBucket(new Date("2026-10-10T01:00:00Z"));
    const b = reminderDayBucket(new Date("2026-10-10T20:00:00Z"));
    const c = reminderDayBucket(new Date("2026-10-11T01:00:00Z"));

    expect(a).toBe(b);
    expect(c).toBe(a + 1);
  });
});

describe("textos", () => {
  it("designação cita projeto e evento", () => {
    expect(buildAssignedMessage({ projectName: "Horta", eventName: "Feira" })).toEqual({
      title: "Nova avaliação para você",
      message: 'Você foi designado para avaliar **Horta** em **Feira**.',
    });
  });

  it("liberada: singular/plural e o título da sessão quando é uma só", () => {
    expect(buildAvailableMessage({ count: 1, eventName: "Feira", sessionTitles: ["Manhã"] })).toEqual({
      title: "Avaliação liberada",
      message: '1 avaliação foi liberada em **Feira** (Manhã) — a sessão começou.',
    });
    expect(buildAvailableMessage({ count: 3, eventName: "Feira" })).toEqual({
      title: "Avaliações liberadas",
      message: '3 avaliações foram liberadas em **Feira** — a sessão começou.',
    });
  });

  it("liberada: várias sessões distintas não listam título (evita mensagem longa); repetidos contam como uma", () => {
    expect(buildAvailableMessage({ count: 2, eventName: "F", sessionTitles: ["A", "B"] }).message).not.toContain("(");
    expect(buildAvailableMessage({ count: 2, eventName: "F", sessionTitles: ["A", "A", ""] }).message).toContain("(A)");
  });

  it("lembrete: singular e plural", () => {
    expect(buildPendingReminderMessage({ count: 1, eventName: "Feira" }).message).toBe('Você tem 1 avaliação pendente em **Feira**.');
    expect(buildPendingReminderMessage({ count: 4, eventName: "Feira" }).message).toBe('Você tem 4 avaliações pendentes em **Feira**.');
    expect(buildPendingReminderMessage({ count: 4, eventName: "Feira" }).title).toBe("Avaliações pendentes");
  });
});

describe("groupByEvaluator", () => {
  it("soma por avaliador e evento, junta títulos distintos e mantém a ordem de chegada", () => {
    const groups = groupByEvaluator([
      { evaluationId: "a", evaluatorId: "u1", eventId: "e1", sessionTitle: "Manhã" },
      { evaluationId: "b", evaluatorId: "u2", eventId: "e1", sessionTitle: "Manhã" },
      { evaluationId: "c", evaluatorId: "u1", eventId: "e1", sessionTitle: "Tarde" },
      { evaluationId: "d", evaluatorId: "u1", eventId: "e1", sessionTitle: "Manhã" },
      { evaluationId: "e", evaluatorId: "u1", eventId: "e2", sessionTitle: null },
    ]);

    expect(groups).toEqual([
      { evaluatorId: "u1", eventId: "e1", evaluationIds: ["a", "c", "d"], sessionTitles: ["Manhã", "Tarde"] },
      { evaluatorId: "u2", eventId: "e1", evaluationIds: ["b"], sessionTitles: ["Manhã"] },
      { evaluatorId: "u1", eventId: "e2", evaluationIds: ["e"], sessionTitles: [] },
    ]);
  });

  it("sem linhas ⇒ sem grupos", () => {
    expect(groupByEvaluator([])).toEqual([]);
  });
});
