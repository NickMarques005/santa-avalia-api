import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Pré-visualização do encerramento (Fase 5) com as fontes SUBSTITUÍDAS: prova a montagem (projetos sem nota,
 * ranking esperado, "antes do previsto", contagens) — o que cada fonte devolve é testado nos próprios serviços.
 */

const NOW = new Date("2026-10-03T12:00:00.000Z");
const HOUR = 3_600_000;
const at = (ms: number) => new Date(NOW.getTime() + ms);

const state = vi.hoisted(() => ({ snapshot: null as Record<string, any> | null }));
const pendingSummary = vi.hoisted(() => ({
  total: 3,
  byStatus: { scheduled: 0, available: 1, in_progress: 2 },
  evaluators: 2,
  perEvaluator: [
    { evaluatorId: "u1", pending: 2 },
    { evaluatorId: "u2", pending: 1 },
  ],
}));

vi.mock("../repositories/eventLifecycle.repository", () => ({
  findLifecycleSnapshotById: vi.fn(async () => (state.snapshot ? structuredClone(state.snapshot) : null)),
}));
vi.mock("./eventLifecycleNotifications.service", () => ({
  EventLifecycleNotifications: { summarizePendingEvaluations: vi.fn(async () => pendingSummary) },
}));

const results = vi.hoisted(() => ({
  findRankableProjects: vi.fn(),
  findProjectIdsWithGradedEvaluations: vi.fn(),
}));
vi.mock("@domains/evaluations/repositories/projectResult.repository", () => ({ ProjectResultRepository: results }));

const forms = vi.hoisted(() => ({ count: vi.fn() }));
vi.mock("@domains/forms/repositories/form.repository", () => ({ FormRepository: forms }));

const schedules = vi.hoisted(() => ({ findOnEventCompleteSchedules: vi.fn() }));
vi.mock("@domains/reports/repositories/reportSchedule.repository", () => schedules);

import { getEventClosePreview } from "./eventClosePreview.service";

const liveEvent = (patch: Record<string, unknown> = {}) => ({
  status: "in_progress",
  isPublished: true,
  isArchived: false,
  isDeleted: false,
  effectiveStartAt: at(-5 * HOUR),
  effectiveEndAt: at(2 * HOUR),
  actualStartAt: at(-5 * HOUR),
  ...patch,
});

const project = (id: string) => ({ id, name: `Projeto ${id}`, image: null });

beforeEach(() => {
  vi.clearAllMocks();
  state.snapshot = liveEvent();
  results.findRankableProjects.mockResolvedValue([project("p1"), project("p2"), project("p3")]);
  results.findProjectIdsWithGradedEvaluations.mockResolvedValue(["p1", "p2"]);
  forms.count.mockResolvedValue(2);
  schedules.findOnEventCompleteSchedules.mockResolvedValue([{ _id: "s1" }]);
});

describe("getEventClosePreview", () => {
  it("evento inexistente ou removido ⇒ 404", async () => {
    state.snapshot = null;
    await expect(getEventClosePreview("e1", NOW)).rejects.toMatchObject({ statusCode: 404 });
    state.snapshot = liveEvent({ isDeleted: true });
    await expect(getEventClosePreview("e1", NOW)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("monta o resumo: pendências, projetos sem nota, formulários a arquivar e relatórios automáticos", async () => {
    const preview = await getEventClosePreview("e1", NOW);

    expect(preview).toMatchObject({
      canComplete: true,
      pendingEvaluations: { total: 3, evaluators: 2 },
      projects: { total: 3, withoutGrade: 1 },
      rankingExpected: true,
      formsToClose: 2,
      onCompleteReports: 1,
    });
    expect(forms.count).toHaveBeenCalledWith({ eventId: "e1", type: "event", status: "published" });
  });

  it("fim agendado no futuro ⇒ early (encerrar agora é antes do previsto) e devolve o horário", async () => {
    const preview = await getEventClosePreview("e1", NOW);
    expect(preview.early).toBe(true);
    expect(preview.scheduledEndAt).toBe(at(2 * HOUR).toISOString());
  });

  it("fim já vencido ⇒ não é antes do previsto", async () => {
    state.snapshot = liveEvent({ effectiveEndAt: at(-1 * HOUR) });
    expect((await getEventClosePreview("e1", NOW)).early).toBe(false);
  });

  it("a prorrogação vale como fim (early considera o novo horário)", async () => {
    state.snapshot = liveEvent({ effectiveEndAt: at(-1 * HOUR), extendedEndAt: at(3 * HOUR) });
    const preview = await getEventClosePreview("e1", NOW);
    expect(preview.early).toBe(true);
    expect(preview.scheduledEndAt).toBe(at(3 * HOUR).toISOString());
  });

  it("nenhuma avaliação com nota ⇒ rankingExpected false e todos os projetos sem nota (fecha sem ranking)", async () => {
    results.findProjectIdsWithGradedEvaluations.mockResolvedValue([]);
    const preview = await getEventClosePreview("e1", NOW);
    expect(preview.rankingExpected).toBe(false);
    expect(preview.projects).toEqual({ total: 3, withoutGrade: 3 });
  });

  it("nota de projeto que não é mais publicado/listado não conta (só os projetos do evento)", async () => {
    results.findProjectIdsWithGradedEvaluations.mockResolvedValue(["p1", "p-fantasma"]);
    const preview = await getEventClosePreview("e1", NOW);
    expect(preview.projects.withoutGrade).toBe(2); // p2 e p3
    expect(preview.rankingExpected).toBe(true);
  });

  it("evento sem projetos ⇒ sem ranking, zero sem nota", async () => {
    results.findRankableProjects.mockResolvedValue([]);
    results.findProjectIdsWithGradedEvaluations.mockResolvedValue([]);
    const preview = await getEventClosePreview("e1", NOW);
    expect(preview.projects).toEqual({ total: 0, withoutGrade: 0 });
    expect(preview.rankingExpected).toBe(false);
  });

  it.each(["upcoming", "completed", "cancelled", "draft"])("status %s ⇒ canComplete false (o diálogo explica em vez de oferecer o botão)", async (status) => {
    state.snapshot = liveEvent({ status });
    expect((await getEventClosePreview("e1", NOW)).canComplete).toBe(false);
  });

  it("evento despublicado ou arquivado não pode ser encerrado", async () => {
    state.snapshot = liveEvent({ isPublished: false });
    expect((await getEventClosePreview("e1", NOW)).canComplete).toBe(false);
    state.snapshot = liveEvent({ isArchived: true });
    expect((await getEventClosePreview("e1", NOW)).canComplete).toBe(false);
  });
});
