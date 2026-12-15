import { beforeEach, describe, expect, it, vi } from "vitest";

/** #19 (resultados publicados) e #21 (feedback disponível ao autor) — quem recebe o quê. */

const dispatch = vi.hoisted(() => vi.fn(async () => undefined));
const authors = vi.hoisted(() => vi.fn());
const projectsWithFeedback = vi.hoisted(() => vi.fn());
const evaluators = vi.hoisted(() => vi.fn());

vi.mock("@domains/notifications/services/notification.service", () => ({ NotificationService: { dispatchNotification: dispatch } }));
vi.mock("@domains/evaluations/repositories/evaluations.repository", () => ({
  EvaluationsRepository: { findEvaluatorIdsByEvent: evaluators, findProjectIdsWithFeedback: projectsWithFeedback },
}));
vi.mock("@domains/projects/services/projectAuthors.service", () => ({ findProjectAuthorsByEvent: authors }));
vi.mock("@domains/awards/services/award.service", () => ({ resolveOwnerAwards: vi.fn(async () => ({ maxScore: 10, items: [] })) }));
vi.mock("@domains/users/repositories/user.repository", () => ({ findUserIdsByRoles: vi.fn(async () => []) }));
// Contagens do metadata do popup (#19) — sem banco no teste.
vi.mock("@domains/projects/models/project.model", () => ({ ProjectModel: { countDocuments: vi.fn(async () => 3) } }));
vi.mock("@domains/evaluations/models/evaluation.model", () => ({ EvaluationModel: { countDocuments: vi.fn(async () => 7) } }));

import { notifyResultsPublished } from "./eventLifecycleNotifications.service";

const event = {
  id: "e1",
  name: "Feira de Ciências",
  organizerIds: ["org1"],
  memberIds: ["m1", "org1"],
  effectiveStartAt: "2026-10-10T12:00:00.000Z",
} as never;

type Call = { userId: string; trigger: string; dedupeKey: string; content: { metadata?: Record<string, unknown> } };
const calls = () => dispatch.mock.calls.map((c) => c[0] as unknown as Call);
const to = (trigger: string) => calls().filter((c) => c.trigger === trigger);

beforeEach(() => {
  vi.clearAllMocks();
  evaluators.mockResolvedValue(["ev1"]);
  projectsWithFeedback.mockResolvedValue(["p1"]);
  authors.mockResolvedValue([
    { projectId: "p1", name: "Robô", slug: "robo-ab12cd34", userIds: ["a1", "m1"] },
    { projectId: "p2", name: "Horta", slug: "horta-ef56gh78", userIds: ["a2"] },
    { projectId: "p3", name: "Sem conta", slug: null, userIds: [] },
  ]);
});

describe("notifyResultsPublished", () => {
  it("#19 vai para organizadores, membros, avaliadores e contas autoras — uma vez por pessoa", async () => {
    await notifyResultsPublished(event, {});

    const recipients = to("results_published").map((c) => c.userId);
    expect(recipients.sort()).toEqual(["a1", "a2", "ev1", "m1", "org1"]);
    expect(new Set(recipients).size).toBe(recipients.length);
    expect(to("results_published").every((c) => c.dedupeKey === "results-published:e1")).toBe(true);
  });

  it("não avisa quem executou a ação", async () => {
    await notifyResultsPublished(event, { excludeUserId: "org1" });
    expect(to("results_published").map((c) => c.userId)).not.toContain("org1");
  });

  it("#21 só para as contas autoras de projetos com feedback exibível, com o projeto no metadata", async () => {
    await notifyResultsPublished(event, {});

    const feedback = to("feedback_available");
    expect(feedback.map((c) => c.userId).sort()).toEqual(["a1", "m1"]);
    expect(feedback[0].content.metadata).toEqual({ projectId: "p1", projectName: "Robô", projectSlug: "robo-ab12cd34" });
    expect(feedback.every((c) => c.dedupeKey === "feedback-available:e1:p1")).toBe(true);
  });

  it("sem comentários nas avaliações ninguém recebe o #21 (mas o #19 sai)", async () => {
    projectsWithFeedback.mockResolvedValue([]);
    await notifyResultsPublished(event, {});
    expect(to("feedback_available")).toHaveLength(0);
    expect(to("results_published").length).toBeGreaterThan(0);
  });

  it("falha ao enfileirar um destinatário não derruba os demais", async () => {
    dispatch.mockRejectedValueOnce(new Error("fila fora"));
    await expect(notifyResultsPublished(event, {})).resolves.toBeUndefined();
    expect(dispatch.mock.calls.length).toBeGreaterThan(4);
  });
});
