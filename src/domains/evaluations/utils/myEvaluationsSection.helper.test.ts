import { describe, expect, it } from "vitest";
import { buildMyEvaluationsSection, type MyEvaluationsSectionRow } from "./myEvaluationsSection.helper";

const NOW = new Date("2026-10-07T12:00:00.000Z");

let seq = 0;
const row = (over: Partial<MyEvaluationsSectionRow> = {}): MyEvaluationsSectionRow => {
  seq += 1;
  return {
    id: `e${seq}`,
    projectId: `p${seq}`,
    projectName: `Projeto ${seq}`,
    projectImageUrl: null,
    formTitle: "Banca",
    eventId: "ev1",
    eventName: "Semana",
    eventStatus: "in_progress",
    status: "available",
    answeredCount: 0,
    questionsTotal: 10,
    startsAt: null,
    endsAt: null,
    deadlineAt: "2026-10-07T18:00:00.000Z",
    sessionTitle: null,
    sessionLocation: null,
    locked: false,
    updatedAt: "2026-10-06T10:00:00.000Z",
    ...over,
  };
};

describe("buildMyEvaluationsSection — estado", () => {
  it("sem avaliações ⇒ empty", () => {
    const s = buildMyEvaluationsSection([], NOW);
    expect(s.state).toBe("empty");
    expect(s.main).toBeNull();
    expect(s.items).toEqual([]);
  });

  it("precedência: live vence upcoming, que vence done", () => {
    const done = row({ status: "completed" });
    const up = row({ status: "scheduled", eventStatus: "upcoming", startsAt: "2026-10-09T14:00:00.000Z" });
    const live = row({ status: "in_progress" });
    expect(buildMyEvaluationsSection([done, up, live], NOW).state).toBe("live");
    expect(buildMyEvaluationsSection([done, up], NOW).state).toBe("upcoming");
    expect(buildMyEvaluationsSection([done], NOW).state).toBe("done");
  });

  it("só encerradas sem concluir (no_show/not_evaluated) ⇒ done, não empty", () => {
    expect(buildMyEvaluationsSection([row({ status: "no_show" }), row({ status: "not_evaluated" })], NOW).state).toBe("done");
  });

  it("bloqueada pelo organizador ou em evento já encerrado/cancelado não conta como pendente", () => {
    const rows = [row({ locked: true }), row({ eventStatus: "completed" }), row({ eventStatus: "cancelled", status: "in_progress" })];
    expect(buildMyEvaluationsSection(rows, NOW).state).toBe("done");
  });

  it("atrasada (overdue) entra na fila live: depois da em andamento, antes da disponível", () => {
    const available = row({ status: "available" });
    const overdue = row({ status: "overdue" });
    const inProgress = row({ status: "in_progress" });
    const s = buildMyEvaluationsSection([available, overdue, inProgress], NOW);

    expect(s.state).toBe("live");
    expect(s.main?.id).toBe(inProgress.id);
    expect(s.items.map((i) => i.id)).toEqual([overdue.id, available.id]);
    expect(s.kpis.openNowCount).toBe(3);
  });

  it("atrasada em evento já encerrado não é pendente", () => {
    expect(buildMyEvaluationsSection([row({ status: "overdue", eventStatus: "completed" })], NOW).state).toBe("done");
  });

  it("agendada com janela já fechada (perdida) não vira upcoming", () => {
    const missed = row({ status: "scheduled", startsAt: "2026-10-07T08:00:00.000Z", endsAt: "2026-10-07T10:00:00.000Z" });
    expect(buildMyEvaluationsSection([missed], NOW).state).toBe("done");
  });

  it("disponível em evento que ainda não começou não é live", () => {
    expect(buildMyEvaluationsSection([row({ eventStatus: "upcoming" })], NOW).state).not.toBe("live");
  });
});

describe("buildMyEvaluationsSection — live", () => {
  it("em andamento vem antes de disponível; depois o prazo mais curto", () => {
    const late = row({ deadlineAt: "2026-10-07T20:00:00.000Z" });
    const soon = row({ deadlineAt: "2026-10-07T15:00:00.000Z" });
    const started = row({ status: "in_progress", deadlineAt: "2026-10-07T22:00:00.000Z" });
    const s = buildMyEvaluationsSection([late, soon, started], NOW);
    expect(s.main?.id).toBe(started.id);
    expect(s.items.map((i) => i.id)).toEqual([soon.id, late.id]);
    expect(s.kpis.openNowCount).toBe(3);
    expect(s.kpis.nextDeadlineAt).toBe("2026-10-07T15:00:00.000Z");
  });

  it("fila = outras abertas + agendadas, no máximo 3; progresso no evento da principal", () => {
    const main = row({ status: "in_progress" });
    const others = [row(), row(), row()];
    const up = row({ status: "scheduled", startsAt: "2026-10-08T09:00:00.000Z" });
    const doneHere = row({ status: "completed" });
    const doneElsewhere = row({ status: "completed", eventId: "ev2" });
    const s = buildMyEvaluationsSection([main, ...others, up, doneHere, doneElsewhere], NOW);
    expect(s.items).toHaveLength(3);
    expect(s.kpis.mainEventProgress).toEqual({ completed: 1, total: 6 });
  });
});

describe("buildMyEvaluationsSection — upcoming", () => {
  it("ordena pela abertura, expõe a próxima e conta a semana e os projetos", () => {
    const later = row({ status: "scheduled", eventStatus: "upcoming", startsAt: "2026-10-20T09:00:00.000Z" });
    const next = row({ status: "scheduled", eventStatus: "upcoming", startsAt: "2026-10-09T14:00:00.000Z" });
    const s = buildMyEvaluationsSection([later, next], NOW);
    expect(s.state).toBe("upcoming");
    expect(s.main?.id).toBe(next.id);
    expect(s.items.map((i) => i.id)).toEqual([next.id, later.id]);
    expect(s.kpis.next7dCount).toBe(1);
    expect(s.kpis.upcomingProjectsCount).toBe(2);
  });
});

describe("buildMyEvaluationsSection — done", () => {
  it("lista as últimas enviadas e resume projetos/eventos/última", () => {
    const a = row({ status: "completed", updatedAt: "2026-10-05T10:00:00.000Z" });
    const b = row({ status: "completed", updatedAt: "2026-10-06T16:42:00.000Z", eventId: "ev2" });
    const s = buildMyEvaluationsSection([a, b], NOW);
    expect(s.state).toBe("done");
    expect(s.counts).toEqual({ total: 2, completed: 2 });
    expect(s.items.map((i) => i.id)).toEqual([b.id, a.id]);
    expect(s.items[0].submittedAt).toBe("2026-10-06T16:42:00.000Z");
    expect(s.kpis.completedProjectsCount).toBe(2);
    expect(s.kpis.completedEventsCount).toBe(2);
    expect(s.kpis.lastSubmitted?.at).toBe("2026-10-06T16:42:00.000Z");
  });
});
