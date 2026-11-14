import { describe, expect, it } from "vitest";
import {
  buildAssignmentView,
  buildAvailabilityView,
  buildEvaluationFormView,
  buildEventSummary,
  buildOccurrence,
  buildTeamMembers,
} from "./evaluationDetail.helper";

const NOW = new Date("2026-10-10T12:00:00.000Z");

describe("buildEventSummary", () => {
  it("o fim efetivo é o prorrogado quando posterior ao previsto", () => {
    const summary = buildEventSummary({
      id: "e1",
      name: "Feira",
      effectiveStartAt: new Date("2026-10-10T09:00:00Z"),
      effectiveEndAt: new Date("2026-10-10T18:00:00Z"),
      extendedEndAt: new Date("2026-10-10T19:00:00Z"),
    });

    expect(summary).toMatchObject({ endsAt: "2026-10-10T18:00:00.000Z", effectiveEndAt: "2026-10-10T19:00:00.000Z", startsAt: "2026-10-10T09:00:00.000Z" });
  });

  it("prorrogação anterior ao previsto não encurta; sem prorrogação vale o previsto; sem datas vira null", () => {
    expect(buildEventSummary({ id: "e", name: "x", effectiveEndAt: "2026-10-10T18:00:00Z", extendedEndAt: "2026-10-10T17:00:00Z" }).effectiveEndAt).toBe("2026-10-10T18:00:00.000Z");
    expect(buildEventSummary({ id: "e", name: "x", effectiveEndAt: "2026-10-10T18:00:00Z" }).effectiveEndAt).toBe("2026-10-10T18:00:00.000Z");
    expect(buildEventSummary({ id: "e", name: "x" })).toMatchObject({ startsAt: null, endsAt: null, effectiveEndAt: null, slug: null, imageUrl: null });
  });

  it("só prorrogado (sem previsto) usa o prorrogado; data inválida vira null", () => {
    expect(buildEventSummary({ id: "e", name: "x", extendedEndAt: "2026-10-10T19:00:00Z" }).effectiveEndAt).toBe("2026-10-10T19:00:00.000Z");
    expect(buildEventSummary({ id: "e", name: "x", effectiveStartAt: "lixo" }).startsAt).toBeNull();
  });

  it("expõe o status do evento (null quando ausente)", () => {
    expect(buildEventSummary({ id: "e", name: "x", status: "in_progress" }).status).toBe("in_progress");
    expect(buildEventSummary({ id: "e", name: "x" }).status).toBeNull();
  });

  it("expõe a imagem de capa e o slug", () => {
    expect(buildEventSummary({ id: "e", name: "x", slug: "feira", image: { url: "https://img" } })).toMatchObject({ slug: "feira", imageUrl: "https://img" });
  });
});

describe("buildTeamMembers", () => {
  it("devolve só id/nome/avatar/líder — e-mail e RA nunca saem, mesmo que cheguem no documento", () => {
    const team = buildTeamMembers([
      { id: "m1", name: "Ana", avatar: "a.png", isLeader: true, email: "ana@x.com", ra: "123" } as any,
      { _id: "m2", name: "Bia" },
    ]);

    expect(team).toEqual([
      { id: "m1", name: "Ana", avatar: "a.png", isLeader: true },
      { id: "m2", name: "Bia", avatar: null, isLeader: false },
    ]);
    expect(JSON.stringify(team)).not.toContain("ana@x.com");
    expect(JSON.stringify(team)).not.toContain("123");
  });

  it("sem integrantes ⇒ lista vazia", () => {
    expect(buildTeamMembers(undefined)).toEqual([]);
    expect(buildTeamMembers(null)).toEqual([]);
  });
});

describe("buildOccurrence", () => {
  it("sessão designada vira Occurrence (datas ISO); sem sessão ⇒ null", () => {
    const occurrence = buildOccurrence({ _id: "s1", eventId: "e1", slotId: "slot", startsAt: new Date("2026-10-10T09:00:00Z"), endsAt: "2026-10-10T10:00:00Z", timezone: "America/Sao_Paulo", title: "Manhã" });

    expect(occurrence).toEqual({
      id: "s1",
      eventId: "e1",
      slotId: "slot",
      startsAt: "2026-10-10T09:00:00.000Z",
      endsAt: "2026-10-10T10:00:00.000Z",
      timezone: "America/Sao_Paulo",
      meta: { title: "Manhã" },
      status: "scheduled",
    });
    expect(buildOccurrence(null)).toBeNull();
    expect(buildOccurrence(undefined)).toBeNull();
  });
});

describe("buildAvailabilityView", () => {
  const window = { startsAt: new Date(NOW.getTime() + 30 * 60_000), endsAt: new Date(NOW.getTime() + 90 * 60_000) };

  it("antes da janela e restrita ⇒ fechada (before_session) com a janela", () => {
    expect(buildAvailabilityView({ restricted: true, window }, NOW)).toEqual({
      open: false,
      reason: "before_session",
      sessionStartsAt: window.startsAt.toISOString(),
      sessionEndsAt: window.endsAt.toISOString(),
    });
  });

  it("sem restrição ou sem sessão ⇒ aberta; sem sessão não há janela para mostrar", () => {
    expect(buildAvailabilityView({ restricted: false, window }, NOW).open).toBe(true);
    expect(buildAvailabilityView({ restricted: true, window: null }, NOW)).toEqual({ open: true, reason: null, sessionStartsAt: null, sessionEndsAt: null });
  });
});

describe("buildEvaluationFormView", () => {
  it("entrega o que a tela lê e NADA de colaboração/dono/token/auditoria", () => {
    const view = buildEvaluationFormView({
      id: "f1",
      title: "Rubrica",
      type: "event",
      status: "published",
      isPublished: true,
      eventId: "e1",
      sections: [{ id: "s1" }],
      settings: { evaluation: {} },
      collaborators: [{ id: "u" }],
      createdBy: { id: "u" },
      ownerId: "o",
      viewToken: "tok",
      editorIds: ["u"],
      publishedBy: "u",
      originFormId: "x",
    });

    expect(Object.keys(view).sort()).toEqual(
      ["description", "eventId", "formSnapshotUrl", "header", "id", "isPublished", "revision", "scoring", "sections", "settings", "status", "theme", "title", "type"].sort(),
    );
    expect(view).toMatchObject({ id: "f1", eventId: "e1", sections: [{ id: "s1" }], description: null, formSnapshotUrl: null });
  });

  it("usa _id quando não há id; form sem seções vira lista vazia", () => {
    expect(buildEvaluationFormView({ _id: "f9", title: "x", type: "event", status: "draft" })).toMatchObject({ id: "f9", sections: [] });
  });
});

describe("buildAssignmentView", () => {
  const assignment = {
    id: "fa1",
    formId: "f1",
    projectId: "p1",
    eventId: "e1",
    accessMode: "restricted",
    restrictedToSessionPeriod: true,
    relativeWeight: 60,
    gradedEvaluators: [
      { userId: "u1", name: "Ana", role: "avaliador", scheduledAt: "2026-10-10T10:00:00Z", consolidationWeight: 70 },
      { userId: "u2", name: "Bia", role: "avaliador", consolidationWeight: 30 },
    ],
    createdAt: "2026-10-01T10:00:00Z",
  };
  const assignmentEvaluations = [
    { evaluatorId: "u1", status: "completed", discarded: false },
    { evaluatorId: "u2", status: "in_progress" },
  ];

  it("o avaliador vê SÓ a própria entrada, sem peso do vínculo nem consolidationWeight, e nada dos demais", () => {
    const { formAssignment, assignedEvaluators } = buildAssignmentView(assignment, { viewerId: "u2", canManage: false }, assignmentEvaluations);

    expect(assignedEvaluators).toEqual([{ userId: "u2", name: "Bia", role: "avaliador", scheduledAt: null, hasCompleted: false }]);
    expect(formAssignment.gradedEvaluators).toEqual([{ userId: "u2", name: "Bia", role: "avaliador", scheduledAt: null }]);
    expect(formAssignment.relativeWeight).toBeNull();
    expect(JSON.stringify({ formAssignment, assignedEvaluators })).not.toContain("Ana");
    expect(JSON.stringify({ formAssignment, assignedEvaluators })).not.toContain("consolidationWeight");
  });

  it("quem gerencia vê todos, com pesos e o progresso (hasCompleted) de cada um", () => {
    const { formAssignment, assignedEvaluators } = buildAssignmentView(assignment, { viewerId: "org", canManage: true }, assignmentEvaluations);

    expect(assignedEvaluators.map((e) => [e.userId, e.hasCompleted, e.consolidationWeight])).toEqual([
      ["u1", true, 70],
      ["u2", false, 30],
    ]);
    expect(formAssignment.relativeWeight).toBe(60);
    expect(formAssignment.gradedEvaluators).toHaveLength(2);
    expect(formAssignment.gradedEvaluators[0]).not.toHaveProperty("hasCompleted");
    expect(formAssignment).toMatchObject({ id: "fa1", formId: "f1", projectId: "p1", eventId: "e1", accessMode: "restricted", createdAt: "2026-10-01T10:00:00.000Z" });
  });

  it("avaliação descartada ou ainda não enviada não conta como concluída", () => {
    const { assignedEvaluators } = buildAssignmentView(assignment, { viewerId: "org", canManage: true }, [
      { evaluatorId: "u1", status: "completed", discarded: true },
      { evaluatorId: "u2", status: "no_show" },
    ]);

    expect(assignedEvaluators.map((e) => e.hasCompleted)).toEqual([false, false]);
  });

  it("avaliador que não consta no vínculo recebe lista vazia (não vaza ninguém)", () => {
    const { assignedEvaluators, formAssignment } = buildAssignmentView(assignment, { viewerId: "intruso", canManage: false }, assignmentEvaluations);

    expect(assignedEvaluators).toEqual([]);
    expect(formAssignment.gradedEvaluators).toEqual([]);
  });
});
