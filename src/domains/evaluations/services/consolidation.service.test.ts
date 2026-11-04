import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Consolidação (Fase 4b) com o repositório SUBSTITUÍDO: prova o que o serviço faz com os dados — montagem do cálculo,
 * cache `project_results` (defasado ⇒ recalcula; `expectedStaleAt`), varredura do loop de manutenção e as 3 leituras.
 * O motor em si (médias, outliers, pesos, ranking) é testado à parte em `consolidation.helper.test.ts`.
 */

const hex = (n: number) => n.toString(16).padStart(24, "0");
const EVENT = hex(1);
const P1 = hex(11);
const P2 = hex(12);
const P3 = hex(13);
const FA1 = hex(21);
const FA2 = hex(22);
const FORM1 = hex(31);
const FORM2 = hex(32);
const U1 = hex(41);
const U2 = hex(42);
const U3 = hex(43);

const repo = vi.hoisted(() => ({
  findCompletedEvaluationsByAssignments: vi.fn(),
  findProjectIdsWithCompletedEvaluations: vi.fn(),
  findEventForConsolidation: vi.fn(),
  findAssignmentsByProject: vi.fn(),
  findAssignmentById: vi.fn(),
  findFormsForConsolidation: vi.fn(),
  findEvaluatorNames: vi.fn(),
  findRankableProjects: vi.fn(),
  findProjectInEvent: vi.fn(),
  findProjectResult: vi.fn(),
  findProjectResultsByEvent: vi.fn(),
  markProjectResultStale: vi.fn(),
  findStaleResultRefs: vi.fn(),
  findStaleResultRefsByEvent: vi.fn(),
  saveProjectResult: vi.fn(),
  setProjectTotalGrade: vi.fn(),
  snapshotClosingResults: vi.fn(),
  claimRankFreeze: vi.fn(),
}));
vi.mock("../repositories/projectResult.repository", () => ({ ProjectResultRepository: repo }));

import {
  RESULT_RECOMPUTE_DEBOUNCE_MS,
  computeProject,
  freezeEventResults,
  getConsolidatedResultService,
  getEventResultsService,
  getProjectResultService,
  markResultStale,
  recomputeEventResults,
  recomputeProjectResult,
  runProjectResultsSweep,
  toResultPayload,
  type ConsolidationData,
} from "./consolidation.service";

const NOW = new Date("2026-10-03T12:00:00.000Z");

const event = (patch: Record<string, unknown> = {}) => ({ id: EVENT, status: "in_progress", method: "simpleMean", outlierThresholdPoints: null, ...patch });

const evRow = (id: number, assignmentId: string, evaluatorId: string, finalPercentage: number | null, patch: Record<string, unknown> = {}) => ({
  _id: hex(id),
  formAssignmentId: assignmentId,
  evaluatorId,
  round: 1,
  finalPercentage,
  finalGrade: finalPercentage === null ? null : finalPercentage / 10,
  discarded: false,
  ...patch,
});

const assignment = (id: string, formId: string, patch: Record<string, unknown> = {}) => ({
  _id: id,
  formId,
  projectId: P1,
  relativeWeight: null,
  gradedEvaluators: [],
  ...patch,
});

const form = (id: string, patch: Record<string, unknown> = {}) => ({ _id: id, title: `Formulário ${id.slice(-2)}`, settings: { evaluation: { scoringMode: "enabled", maxScore: 10 } }, ...patch });

const resultRow = (projectId: string, finalPercentage: number | null, patch: Record<string, unknown> = {}) => ({
  _id: hex(900),
  eventId: EVENT,
  projectId,
  finalPercentage,
  displayScore: finalPercentage === null ? null : finalPercentage / 10,
  displayMaxScore: 10,
  perFormScores: finalPercentage === null ? [] : [{ formAssignmentId: FA1, formId: FORM1, round: 1, relativeWeight: 100, maxScore: 10, percentage: finalPercentage, score: finalPercentage / 10, evaluationsCount: 2, discardedCount: 0, outlierEvaluationIds: [] }],
  evaluationsCount: finalPercentage === null ? 0 : 2,
  status: "provisional",
  method: "simpleMean",
  computedAt: NOW,
  staleAt: null,
  ...patch,
});

beforeEach(() => {
  vi.clearAllMocks();
  for (const fn of Object.values(repo)) fn.mockReset();
  repo.findEventForConsolidation.mockResolvedValue(event());
  repo.findAssignmentsByProject.mockResolvedValue([assignment(FA1, FORM1)]);
  repo.findFormsForConsolidation.mockResolvedValue([form(FORM1)]);
  repo.findCompletedEvaluationsByAssignments.mockResolvedValue([evRow(101, FA1, U1, 80), evRow(102, FA1, U2, 60)]);
  repo.findProjectIdsWithCompletedEvaluations.mockResolvedValue([]);
  repo.findStaleResultRefsByEvent.mockResolvedValue([]);
  repo.findProjectResultsByEvent.mockResolvedValue([]);
  repo.findRankableProjects.mockResolvedValue([]);
  repo.findEvaluatorNames.mockResolvedValue(new Map());
  repo.findStaleResultRefs.mockResolvedValue([]);
  repo.saveProjectResult.mockResolvedValue(undefined);
  repo.setProjectTotalGrade.mockResolvedValue(undefined);
  repo.markProjectResultStale.mockResolvedValue(undefined);
  repo.snapshotClosingResults.mockResolvedValue(undefined);
  repo.claimRankFreeze.mockResolvedValue(true);
});

describe("computeProject (dados → resultado)", () => {
  const data = (patch: Partial<ConsolidationData> = {}): ConsolidationData => ({
    event: { method: "simpleMean", outlierThresholdPoints: null },
    assignments: [assignment(FA1, FORM1), assignment(FA2, FORM2)] as never,
    forms: new Map([[FORM1, form(FORM1)], [FORM2, form(FORM2)]]) as never,
    evaluations: [evRow(1, FA1, U1, 90), evRow(2, FA1, U2, 70), evRow(3, FA2, U1, 50)] as never,
    ...patch,
  });

  it("junta os formulários com nota por partes iguais (sem pesos)", () => {
    const { project } = computeProject(data());
    expect(project.finalPercentage).toBe(65); // (80 + 50) / 2
    expect(project.perFormScores.map((s) => [s.formAssignmentId, s.percentage, s.relativeWeight])).toEqual([[FA1, 80, 50], [FA2, 50, 50]]);
  });

  it("vínculo sem nenhuma avaliação concluída fica de fora (não vira 0)", () => {
    const { project, perAssignment } = computeProject(data({ evaluations: [evRow(1, FA1, U1, 90)] as never }));
    expect(project.finalPercentage).toBe(90);
    expect(project.perFormScores).toHaveLength(1);
    expect(perAssignment[1].effectiveRound).toBeNull();
  });

  it("usa o ÚLTIMO round com avaliação válida de cada vínculo", () => {
    const evaluations = [evRow(1, FA1, U1, 40), evRow(2, FA1, U1, 90, { round: 2 }), evRow(3, FA1, U2, 100, { round: 2, discarded: true })];
    const { perAssignment, project } = computeProject(data({ assignments: [assignment(FA1, FORM1)] as never, evaluations: evaluations as never }));
    expect(perAssignment[0].effectiveRound).toBe(2);
    expect(project.finalPercentage).toBe(90);
    expect(project.perFormScores[0]).toMatchObject({ round: 2, evaluationsCount: 1, discardedCount: 1 });
  });

  it("round 2 só com descartada: volta ao round 1", () => {
    const evaluations = [evRow(1, FA1, U1, 40), evRow(2, FA1, U1, 90, { round: 2, discarded: true })];
    const { project } = computeProject(data({ assignments: [assignment(FA1, FORM1)] as never, evaluations: evaluations as never }));
    expect(project.perFormScores[0]).toMatchObject({ round: 1, percentage: 40 });
  });

  it("avaliação sem nota (finalPercentage null) não entra nem cria resultado", () => {
    const { project } = computeProject(data({ evaluations: [evRow(1, FA1, U1, null), evRow(2, FA2, U1, null)] as never }));
    expect(project.finalPercentage).toBeNull();
    expect(project.displayScore).toBeNull();
  });

  it("método ponderado usa o consolidationWeight do vínculo; o peso relativo entre formulários vem do vínculo", () => {
    const assignments = [
      assignment(FA1, FORM1, { relativeWeight: 75, gradedEvaluators: [{ userId: U1, consolidationWeight: 100 }, { userId: U2, consolidationWeight: 0 }] }),
      assignment(FA2, FORM2, { relativeWeight: 25 }),
    ];
    const { project } = computeProject(data({ event: { method: "weightedMean", outlierThresholdPoints: null }, assignments: assignments as never }));
    // FA1: só U1 pesa ⇒ 90; FA2 = 50 ⇒ 0,75 × 90 + 0,25 × 50
    expect(project.finalPercentage).toBe(80);
  });

  it("outlier usa o limite do evento em pontos da escala do formulário", () => {
    const evaluations = [evRow(1, FA1, U1, 80), evRow(2, FA1, U2, 80), evRow(3, FA1, U3, 20)];
    const { perAssignment } = computeProject(
      data({ event: { method: "simpleMean", outlierThresholdPoints: 3 }, assignments: [assignment(FA1, FORM1)] as never, evaluations: evaluations as never }),
    );
    expect(perAssignment[0].consolidation.outlierEvaluationIds).toEqual([hex(3)]);
  });

  it("escala do formulário vem de settings.evaluation.maxScore (scoring legado só como reserva)", () => {
    const forms = new Map([[FORM1, form(FORM1, { settings: { evaluation: { maxScore: 100 } } })]]);
    const { project } = computeProject(data({ assignments: [assignment(FA1, FORM1)] as never, forms: forms as never }));
    expect(project.displayMaxScore).toBe(100);
    expect(project.displayScore).toBe(80);
  });
});

describe("toResultPayload", () => {
  const project = computeProject({
    event: { method: "simpleMean", outlierThresholdPoints: null },
    assignments: [assignment(FA1, FORM1)] as never,
    forms: new Map([[FORM1, form(FORM1)]]) as never,
    evaluations: [evRow(1, FA1, U1, 80)] as never,
  }).project;

  it("em andamento ⇒ provisório; evento encerrado ou final explícito ⇒ final", () => {
    expect(toResultPayload({ method: "simpleMean", status: "in_progress" }, project, NOW).status).toBe("provisional");
    expect(toResultPayload({ method: "simpleMean", status: "completed" }, project, NOW).status).toBe("final");
    expect(toResultPayload({ method: "simpleMean", status: "in_progress" }, project, NOW, true).status).toBe("final");
  });

  it("converte ids para ObjectId e carrega método/instante do cálculo", () => {
    const payload = toResultPayload({ method: "weightedMean", status: "in_progress" }, project, NOW);
    expect(payload).toMatchObject({ finalPercentage: 80, displayScore: 8, displayMaxScore: 10, method: "weightedMean", computedAt: NOW, evaluationsCount: 1 });
    expect(String(payload.perFormScores[0].formAssignmentId)).toBe(FA1);
    expect(payload.perFormScores[0].formAssignmentId).toBeInstanceOf(Object);
  });
});

describe("recomputeProjectResult", () => {
  it("grava o resultado, repassa o staleAt visto e desnormaliza Project.totalGrade", async () => {
    const staleAt = new Date("2026-10-03T11:59:00.000Z");
    const payload = await recomputeProjectResult(EVENT, P1, { expectedStaleAt: staleAt, now: NOW });

    expect(payload).toMatchObject({ finalPercentage: 70, displayScore: 7, status: "provisional" });
    expect(repo.saveProjectResult).toHaveBeenCalledWith(EVENT, P1, expect.objectContaining({ finalPercentage: 70 }), staleAt);
    expect(repo.setProjectTotalGrade).toHaveBeenCalledWith(P1, 7, NOW);
  });

  it("sem nenhuma nota ⇒ totalGrade vira null (zera nota antiga ao reabrir)", async () => {
    repo.findCompletedEvaluationsByAssignments.mockResolvedValue([]);
    await recomputeProjectResult(EVENT, P1, { now: NOW });
    expect(repo.saveProjectResult).toHaveBeenCalledWith(EVENT, P1, expect.objectContaining({ finalPercentage: null, perFormScores: [] }), null);
    expect(repo.setProjectTotalGrade).toHaveBeenCalledWith(P1, null, NOW);
  });

  it("evento inexistente ⇒ null e nada é gravado", async () => {
    repo.findEventForConsolidation.mockResolvedValue(null);
    await expect(recomputeProjectResult(EVENT, P1)).resolves.toBeNull();
    expect(repo.saveProjectResult).not.toHaveBeenCalled();
    expect(repo.setProjectTotalGrade).not.toHaveBeenCalled();
  });

  it("usa o evento já carregado (sem nova consulta) e o flag final", async () => {
    const payload = await recomputeProjectResult(EVENT, P1, { event: event() as never, final: true });
    expect(repo.findEventForConsolidation).not.toHaveBeenCalled();
    expect(payload?.status).toBe("final");
  });

  describe("depois do congelamento (revisão pós-encerramento)", () => {
    const FROZEN_AT = new Date("2026-10-03T10:00:00.000Z");
    const frozenEvent = () => event({ status: "completed", rankFrozenAt: FROZEN_AT }) as never;
    // nota atual das avaliações do beforeEach = 70 (média de 80 e 60)
    const savedAt70 = (patch: Record<string, unknown> = {}) =>
      resultRow(P1, 70, { status: "final", closingPercentage: 70, closingDisplayScore: 7, revision: 0, revisedAt: null, ...patch });

    it("evento NÃO congelado: nem lê o resultado anterior (caminho barato de sempre) nem mexe em revisão", async () => {
      await recomputeProjectResult(EVENT, P1, { event: event() as never, now: NOW });
      expect(repo.findProjectResult).not.toHaveBeenCalled();
      expect(repo.saveProjectResult.mock.calls[0][2]).not.toHaveProperty("revision");
    });

    it("nota mudou (descartou uma avaliação) ⇒ grava revisedAt/revision e devolve o snapshot do encerramento", async () => {
      repo.findProjectResult.mockResolvedValue(savedAt70());
      repo.findCompletedEvaluationsByAssignments.mockResolvedValue([evRow(101, FA1, U1, 80), evRow(102, FA1, U2, 60, { discarded: true })]); // sobra 80

      const payload = await recomputeProjectResult(EVENT, P1, { event: frozenEvent(), now: NOW });

      expect(repo.saveProjectResult).toHaveBeenCalledWith(EVENT, P1, expect.objectContaining({ finalPercentage: 80, revisedAt: NOW, revision: 1 }), null);
      expect(payload).toMatchObject({ finalPercentage: 80, revision: 1, revisedAt: NOW, closingPercentage: 70, closingDisplayScore: 7 });
    });

    it("nota igual (recálculo à toa) ⇒ não revisa, mas devolve o estado de fechamento que já existe", async () => {
      repo.findProjectResult.mockResolvedValue(savedAt70({ revision: 2, revisedAt: new Date("2026-10-03T11:00:00.000Z") }));

      const payload = await recomputeProjectResult(EVENT, P1, { event: frozenEvent(), now: NOW });

      expect(repo.saveProjectResult.mock.calls[0][2]).not.toHaveProperty("revision");
      expect(payload).toMatchObject({ revision: 2, closingDisplayScore: 7 });
    });

    it("segunda mudança soma sobre a primeira", async () => {
      repo.findProjectResult.mockResolvedValue(savedAt70({ revision: 1 }));
      repo.findCompletedEvaluationsByAssignments.mockResolvedValue([evRow(101, FA1, U1, 80)]);
      await recomputeProjectResult(EVENT, P1, { event: frozenEvent(), now: NOW });
      expect(repo.saveProjectResult.mock.calls[0][2]).toMatchObject({ revision: 2 });
    });
  });
});

describe("freezeEventResults (congelar no encerramento)", () => {
  const completed = (patch: Record<string, unknown> = {}) => event({ status: "completed", rankFrozenAt: null, ...patch });

  it("recalcula tudo como final, tira o snapshot de fechamento e SÓ ENTÃO grava o marcador", async () => {
    repo.findEventForConsolidation.mockResolvedValue(completed());
    repo.findProjectResultsByEvent.mockResolvedValue([resultRow(P1, 70)]);
    repo.findProjectIdsWithCompletedEvaluations.mockResolvedValue([P1, P2]);

    const report = await freezeEventResults(EVENT, NOW);

    expect(report).toEqual({ recomputed: 2, frozen: true });
    expect(repo.saveProjectResult).toHaveBeenCalledTimes(2);
    expect(repo.saveProjectResult.mock.calls.every(([, , payload]) => payload.status === "final")).toBe(true);
    expect(repo.snapshotClosingResults).toHaveBeenCalledWith(EVENT);
    expect(repo.claimRankFreeze).toHaveBeenCalledWith(EVENT, NOW);

    const lastSave = Math.max(...repo.saveProjectResult.mock.invocationCallOrder);
    expect(lastSave).toBeLessThan(repo.snapshotClosingResults.mock.invocationCallOrder[0]);
    expect(repo.snapshotClosingResults.mock.invocationCallOrder[0]).toBeLessThan(repo.claimRankFreeze.mock.invocationCallOrder[0]);
  });

  it("o recálculo do próprio congelamento NÃO conta como revisão (marcador ainda ausente)", async () => {
    repo.findEventForConsolidation.mockResolvedValue(completed());
    repo.findProjectResultsByEvent.mockResolvedValue([resultRow(P1, 10)]); // nota antiga bem diferente da atual (70)

    await freezeEventResults(EVENT, NOW);

    expect(repo.findProjectResult).not.toHaveBeenCalled();
    expect(repo.saveProjectResult.mock.calls[0][2]).not.toHaveProperty("revision");
  });

  it("já congelado ⇒ no-op (idempotente: nada recalculado, nada regravado)", async () => {
    repo.findEventForConsolidation.mockResolvedValue(completed({ rankFrozenAt: NOW }));
    await expect(freezeEventResults(EVENT, NOW)).resolves.toEqual({ recomputed: 0, frozen: false });
    expect(repo.saveProjectResult).not.toHaveBeenCalled();
    expect(repo.snapshotClosingResults).not.toHaveBeenCalled();
    expect(repo.claimRankFreeze).not.toHaveBeenCalled();
  });

  it("evento que não está encerrado (ou não existe) ⇒ no-op — congelar em andamento seria prematuro", async () => {
    repo.findEventForConsolidation.mockResolvedValue(event({ status: "in_progress" }));
    await expect(freezeEventResults(EVENT, NOW)).resolves.toEqual({ recomputed: 0, frozen: false });
    repo.findEventForConsolidation.mockResolvedValue(null);
    await expect(freezeEventResults(EVENT, NOW)).resolves.toEqual({ recomputed: 0, frozen: false });
    expect(repo.claimRankFreeze).not.toHaveBeenCalled();
  });

  it("falha no recálculo propaga e o marcador NÃO é gravado (o retry refaz tudo)", async () => {
    repo.findEventForConsolidation.mockResolvedValue(completed());
    repo.findProjectIdsWithCompletedEvaluations.mockResolvedValue([P1]);
    repo.saveProjectResult.mockRejectedValue(new Error("mongo caiu"));

    await expect(freezeEventResults(EVENT, NOW)).rejects.toThrow("mongo caiu");
    expect(repo.snapshotClosingResults).not.toHaveBeenCalled();
    expect(repo.claimRankFreeze).not.toHaveBeenCalled();
  });

  it("evento sem nenhuma avaliação com nota fecha sem ranking (nada a recalcular, mas congela)", async () => {
    repo.findEventForConsolidation.mockResolvedValue(completed());

    await expect(freezeEventResults(EVENT, NOW)).resolves.toEqual({ recomputed: 0, frozen: true });
    expect(repo.claimRankFreeze).toHaveBeenCalledTimes(1);
  });

  it("outro executor congelou antes (CAS perdeu) ⇒ frozen:false, sem erro", async () => {
    repo.findEventForConsolidation.mockResolvedValue(completed());
    repo.claimRankFreeze.mockResolvedValue(false);
    await expect(freezeEventResults(EVENT, NOW)).resolves.toMatchObject({ frozen: false });
  });
});

describe("markResultStale", () => {
  it("marca com o instante atual", async () => {
    await markResultStale(EVENT, P1);
    expect(repo.markProjectResultStale).toHaveBeenCalledWith(EVENT, P1, expect.any(Date));
  });

  it("sem evento (apresentação) não marca nada", async () => {
    await markResultStale(null, P1);
    await markResultStale(undefined, P1);
    expect(repo.markProjectResultStale).not.toHaveBeenCalled();
  });

  it("nunca lança — o fluxo que mudou a avaliação não pode falhar por causa do cache", async () => {
    repo.markProjectResultStale.mockRejectedValue(new Error("mongo caiu"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(markResultStale(EVENT, P1)).resolves.toBeUndefined();
    spy.mockRestore();
  });
});

describe("recomputeEventResults", () => {
  it("recalcula cada projeto com resultado gravado OU avaliação concluída (sem repetir)", async () => {
    repo.findProjectResultsByEvent.mockResolvedValue([resultRow(P1, 70)]);
    repo.findProjectIdsWithCompletedEvaluations.mockResolvedValue([P1, P2]);

    await expect(recomputeEventResults(EVENT, { final: true })).resolves.toEqual({ recomputed: 2 });
    expect(repo.saveProjectResult).toHaveBeenCalledTimes(2);
    expect(repo.saveProjectResult.mock.calls.every(([, , payload]) => payload.status === "final")).toBe(true);
  });

  it("evento inexistente ⇒ 0", async () => {
    repo.findEventForConsolidation.mockResolvedValue(null);
    await expect(recomputeEventResults(EVENT)).resolves.toEqual({ recomputed: 0 });
  });
});

describe("runProjectResultsSweep", () => {
  it("só pega o que está defasado há mais que o debounce e limita o lote", async () => {
    await runProjectResultsSweep(NOW);
    expect(repo.findStaleResultRefs).toHaveBeenCalledWith(new Date(NOW.getTime() - RESULT_RECOMPUTE_DEBOUNCE_MS), 50);
  });

  it("recalcula cada um com o staleAt visto e consulta cada evento uma vez só", async () => {
    const t1 = new Date("2026-10-03T11:00:00.000Z");
    const t2 = new Date("2026-10-03T11:30:00.000Z");
    repo.findStaleResultRefs.mockResolvedValue([
      { eventId: EVENT, projectId: P1, staleAt: t1 },
      { eventId: EVENT, projectId: P2, staleAt: t2 },
    ]);

    await expect(runProjectResultsSweep(NOW)).resolves.toEqual({ candidates: 2, recomputed: 2, failed: 0 });
    expect(repo.findEventForConsolidation).toHaveBeenCalledTimes(1);
    expect(repo.saveProjectResult.mock.calls.map(([, projectId, , expected]) => [projectId, expected])).toEqual([[P1, t1], [P2, t2]]);
  });

  it("um projeto que falha não impede os outros nem some (continua defasado para a próxima passada)", async () => {
    repo.findStaleResultRefs.mockResolvedValue([
      { eventId: EVENT, projectId: P1, staleAt: NOW },
      { eventId: EVENT, projectId: P2, staleAt: NOW },
    ]);
    repo.saveProjectResult.mockRejectedValueOnce(new Error("mongo oscilou"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(runProjectResultsSweep(NOW)).resolves.toEqual({ candidates: 2, recomputed: 1, failed: 1 });
    spy.mockRestore();
  });

  it("evento que não existe mais conta como falha, sem derrubar a passada", async () => {
    repo.findStaleResultRefs.mockResolvedValue([{ eventId: EVENT, projectId: P1, staleAt: NOW }]);
    repo.findEventForConsolidation.mockResolvedValue(null);
    await expect(runProjectResultsSweep(NOW)).resolves.toEqual({ candidates: 1, recomputed: 0, failed: 1 });
  });

  it("nada defasado ⇒ nada a fazer", async () => {
    await expect(runProjectResultsSweep(NOW)).resolves.toEqual({ candidates: 0, recomputed: 0, failed: 0 });
    expect(repo.findEventForConsolidation).not.toHaveBeenCalled();
  });
});

describe("getEventResultsService (ranking)", () => {
  const projects = [
    { id: P1, name: "Alfa", image: null },
    { id: P2, name: "Beta", image: "https://img/beta.png" },
    { id: P3, name: "Gama", image: null },
  ];

  it("evento inexistente ⇒ 404", async () => {
    repo.findEventForConsolidation.mockResolvedValue(null);
    await expect(getEventResultsService(EVENT)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("congelado: devolve frozenAt, marca de revisão por projeto (com a nota do encerramento) e o total de revisados", async () => {
    const REVISED_AT = new Date("2026-10-03T13:00:00.000Z");
    repo.findEventForConsolidation.mockResolvedValue(event({ status: "completed", rankFrozenAt: NOW }));
    repo.findRankableProjects.mockResolvedValue(projects);
    repo.findProjectResultsByEvent.mockResolvedValue([
      resultRow(P1, 90, { status: "final", closingDisplayScore: 7, revision: 2, revisedAt: REVISED_AT }),
      resultRow(P2, 80, { status: "final", closingDisplayScore: 8, revision: 0 }),
    ]);

    const out = await getEventResultsService(EVENT);

    expect(out.frozenAt).toBe(NOW.toISOString());
    expect(out.summary.revisedCount).toBe(1);
    expect(out.items.find((item) => item.projectId === P1)).toMatchObject({ revised: true, revision: 2, revisedAt: REVISED_AT.toISOString(), closingDisplayScore: 7 });
    expect(out.items.find((item) => item.projectId === P2)).toMatchObject({ revised: false, revision: 0, revisedAt: null });
    expect(out.items.find((item) => item.projectId === P3)).toMatchObject({ revised: false, closingDisplayScore: null }); // nunca avaliado
  });

  it("em andamento / encerrado antes do congelamento existir: frozenAt null e nenhum revisado", async () => {
    repo.findRankableProjects.mockResolvedValue(projects);
    repo.findProjectResultsByEvent.mockResolvedValue([resultRow(P1, 90)]);

    const out = await getEventResultsService(EVENT);

    expect(out.frozenAt).toBeNull();
    expect(out.summary.revisedCount).toBe(0);
  });

  it("ordena por nota, empate divide a posição e quem não tem nota fica por último sem posição", async () => {
    repo.findRankableProjects.mockResolvedValue(projects);
    repo.findProjectResultsByEvent.mockResolvedValue([resultRow(P1, 80), resultRow(P2, 80)]); // P3 nunca avaliado

    const out = await getEventResultsService(EVENT);

    expect(out.items.map((i) => [i.projectName, i.rank, i.tied, i.finalPercentage])).toEqual([
      ["Alfa", 1, true, 80],
      ["Beta", 1, true, 80],
      ["Gama", null, false, null],
    ]);
    expect(out.summary).toEqual({ totalProjects: 3, rankedCount: 2, unrankedCount: 1, revisedCount: 0 });
    expect(out.items[1]).toMatchObject({ projectImage: "https://img/beta.png", displayMaxScore: 10, formsCount: 1 });
    expect(out.status).toBe("provisional");
    expect(repo.saveProjectResult).not.toHaveBeenCalled(); // nada defasado ⇒ lê o cache
  });

  it("recalcula na hora o que está defasado e lê o valor NOVO", async () => {
    const staleAt = new Date("2026-10-03T11:59:50.000Z");
    repo.findRankableProjects.mockResolvedValue([projects[0]]);
    repo.findProjectResultsByEvent
      .mockResolvedValueOnce([resultRow(P1, 10, { staleAt })]) // antes do recálculo
      .mockResolvedValueOnce([resultRow(P1, 70)]); // depois
    repo.findStaleResultRefsByEvent.mockResolvedValue([{ eventId: EVENT, projectId: P1, staleAt }]);

    const out = await getEventResultsService(EVENT);

    expect(repo.saveProjectResult).toHaveBeenCalledWith(EVENT, P1, expect.anything(), staleAt);
    expect(out.items[0].finalPercentage).toBe(70);
  });

  it("projeto com avaliação concluída mas SEM resultado (marcação perdida) é calculado na leitura", async () => {
    repo.findRankableProjects.mockResolvedValue([projects[0]]);
    repo.findProjectIdsWithCompletedEvaluations.mockResolvedValue([P1]);
    repo.findProjectResultsByEvent.mockResolvedValueOnce([]).mockResolvedValueOnce([resultRow(P1, 70)]);

    const out = await getEventResultsService(EVENT);

    expect(repo.saveProjectResult).toHaveBeenCalledWith(EVENT, P1, expect.anything(), null);
    expect(out.items[0].rank).toBe(1);
  });

  it("projeto fora dos publicados/vivos não entra, mesmo com resultado gravado", async () => {
    repo.findRankableProjects.mockResolvedValue([projects[0]]);
    repo.findProjectResultsByEvent.mockResolvedValue([resultRow(P1, 60), resultRow(P2, 99)]);
    const out = await getEventResultsService(EVENT);
    expect(out.items.map((i) => i.projectId)).toEqual([P1]);
  });

  it("evento encerrado ⇒ status final", async () => {
    repo.findEventForConsolidation.mockResolvedValue(event({ status: "completed" }));
    expect((await getEventResultsService(EVENT)).status).toBe("final");
  });
});

describe("getProjectResultService", () => {
  beforeEach(() => {
    repo.findProjectInEvent.mockResolvedValue({ name: "Alfa" });
    repo.findProjectResultsByEvent.mockResolvedValue([resultRow(P1, 70), resultRow(P2, 90)]);
  });

  it("projeto de outro evento / inexistente ⇒ 404", async () => {
    repo.findProjectInEvent.mockResolvedValue(null);
    await expect(getProjectResultService(EVENT, P1)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("resultado em dia: lê o cache (sem recalcular) e devolve posição + títulos dos formulários", async () => {
    repo.findProjectResult.mockResolvedValue(resultRow(P1, 70));
    repo.findFormsForConsolidation.mockResolvedValue([form(FORM1, { title: "Rubrica de Ciências" })]);

    const out = await getProjectResultService(EVENT, P1);

    expect(repo.saveProjectResult).not.toHaveBeenCalled();
    expect(out).toMatchObject({ projectId: P1, projectName: "Alfa", finalPercentage: 70, displayScore: 7, rank: 2, tied: false, rankedCount: 2, status: "provisional" });
    expect(out.perFormScores[0]).toMatchObject({ formAssignmentId: FA1, formTitle: "Rubrica de Ciências", relativeWeight: 100, round: 1 });
  });

  it("resultado defasado ou inexistente ⇒ recalcula antes de responder", async () => {
    const staleAt = new Date("2026-10-03T11:59:50.000Z");
    repo.findProjectResult.mockResolvedValue(resultRow(P1, 10, { staleAt }));
    const out = await getProjectResultService(EVENT, P1);
    expect(repo.saveProjectResult).toHaveBeenCalledWith(EVENT, P1, expect.anything(), staleAt);
    expect(out.finalPercentage).toBe(70); // do cálculo novo (80 e 60), não do cache velho (10)

    repo.saveProjectResult.mockClear();
    repo.findProjectResult.mockResolvedValue(null);
    await getProjectResultService(EVENT, P1);
    expect(repo.saveProjectResult).toHaveBeenCalledWith(EVENT, P1, expect.anything(), null);
  });

  it("projeto sem nota: rank null", async () => {
    repo.findProjectResult.mockResolvedValue(resultRow(P1, null));
    repo.findProjectResultsByEvent.mockResolvedValue([resultRow(P1, null), resultRow(P2, 90)]);
    const out = await getProjectResultService(EVENT, P1);
    expect(out).toMatchObject({ finalPercentage: null, rank: null, rankedCount: 1, perFormScores: [] });
  });
});

describe("getConsolidatedResultService", () => {
  beforeEach(() => {
    repo.findAssignmentById.mockResolvedValue({ ...assignment(FA1, FORM1), eventId: EVENT, projectId: P1 });
    repo.findEvaluatorNames.mockResolvedValue(new Map([[U1, "Ana"], [U2, "Bruno"]]));
  });

  it("vínculo de outro evento ou de outro projeto ⇒ 404", async () => {
    repo.findAssignmentById.mockResolvedValue({ ...assignment(FA1, FORM1), eventId: hex(2), projectId: P1 });
    await expect(getConsolidatedResultService(EVENT, P1, FA1)).rejects.toMatchObject({ statusCode: 404 });
    repo.findAssignmentById.mockResolvedValue({ ...assignment(FA1, FORM1), eventId: EVENT, projectId: P2 });
    await expect(getConsolidatedResultService(EVENT, P1, FA1)).rejects.toMatchObject({ statusCode: 404 });
    repo.findAssignmentById.mockResolvedValue(null);
    await expect(getConsolidatedResultService(EVENT, P1, FA1)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("monta a visão do vínculo no round efetivo, com nomes e a escala do formulário", async () => {
    const out = await getConsolidatedResultService(EVENT, P1, FA1);

    expect(out).toMatchObject({
      contextType: "event",
      formAssignmentId: FA1,
      formTitle: "Formulário 1f",
      round: 1,
      effectiveRound: 1,
      countsForProject: true,
      gradeMode: "calculated",
      maxScore: 10,
      finalGrade: 7,
      finalPercentage: 70,
      method: "simpleMean",
      effectiveMethod: "simpleMean",
      weightsFallback: false,
      evaluationsConsidered: 2,
      evaluationsDiscarded: 0,
      outlierThresholdPoints: null,
    });
    expect(out.rounds).toEqual([{ round: 1, completed: 2, valid: 2 }]);
    expect(out.entries.map((e) => [e.evaluatorName, e.grade, e.percentage])).toEqual([["Ana", 8, 80], ["Bruno", 6, 60]]);
  });

  it("traz o comentário geral de cada avaliador (vazio vira null)", async () => {
    repo.findCompletedEvaluationsByAssignments.mockResolvedValue([
      evRow(101, FA1, U1, 80, { generalFeedback: "Ótimo trabalho" }),
      evRow(102, FA1, U2, 60, { generalFeedback: "   " }),
      evRow(103, FA1, U3, 70),
    ]);
    const out = await getConsolidatedResultService(EVENT, P1, FA1);
    expect(out.entries.map((e) => e.generalFeedback)).toEqual(["Ótimo trabalho", null, null]);
  });

  it("descartada aparece com motivo/quando, fora da média; o round exibido pode não contar para o projeto", async () => {
    const discardedAt = new Date("2026-10-03T10:00:00.000Z");
    repo.findCompletedEvaluationsByAssignments.mockResolvedValue([
      evRow(101, FA1, U1, 80),
      evRow(102, FA1, U2, 60),
      evRow(103, FA1, U2, 10, { round: 2, discarded: true, discardReason: "nota fora do padrão", discardedAt }),
    ]);

    const round2 = await getConsolidatedResultService(EVENT, P1, FA1, 2);
    expect(round2).toMatchObject({ round: 2, effectiveRound: 1, countsForProject: false, finalPercentage: null, finalGrade: null, evaluationsConsidered: 0, evaluationsDiscarded: 1 });
    expect(round2.entries[0]).toMatchObject({ discarded: true, discardReason: "nota fora do padrão", discardedAt: discardedAt.toISOString() });
    expect(round2.rounds).toEqual([{ round: 1, completed: 2, valid: 2 }, { round: 2, completed: 1, valid: 0 }]);

    const byDefault = await getConsolidatedResultService(EVENT, P1, FA1);
    expect(byDefault).toMatchObject({ round: 1, countsForProject: true, finalPercentage: 70 });
    expect(byDefault.entries.every((e) => e.discardReason === null)).toBe(true);
  });

  it("sem nenhuma avaliação válida: exibe o último round concluído (para o organizador conseguir restaurar)", async () => {
    repo.findCompletedEvaluationsByAssignments.mockResolvedValue([evRow(103, FA1, U2, 10, { round: 3, discarded: true })]);
    const out = await getConsolidatedResultService(EVENT, P1, FA1);
    expect(out).toMatchObject({ round: 3, effectiveRound: null, countsForProject: false, finalPercentage: null });
  });

  it("sem nenhuma avaliação concluída: round 1 vazio, sem nota", async () => {
    repo.findCompletedEvaluationsByAssignments.mockResolvedValue([]);
    const out = await getConsolidatedResultService(EVENT, P1, FA1);
    expect(out).toMatchObject({ round: 1, effectiveRound: null, finalPercentage: null, entries: [], rounds: [] });
  });

  it("outliers: limite do evento, destaque nas entradas e atalho `outliers`", async () => {
    repo.findEventForConsolidation.mockResolvedValue(event({ outlierThresholdPoints: 3 }));
    repo.findCompletedEvaluationsByAssignments.mockResolvedValue([evRow(101, FA1, U1, 80), evRow(102, FA1, U2, 80), evRow(103, FA1, U3, 20)]);
    repo.findEvaluatorNames.mockResolvedValue(new Map([[U3, "Carla"]]));

    const out = await getConsolidatedResultService(EVENT, P1, FA1);

    expect(out.outlierThresholdPoints).toBe(3);
    expect(out.outliers.map((e) => [e.evaluatorName, e.deviation])).toEqual([["Carla", -4]]); // média 60 ⇒ 20 % desvia −40 pp = −4 pts
    expect(out.entries.find((e) => e.evaluatorId === U1)).toMatchObject({ outlier: false, deviation: 2, evaluatorName: null });
  });

  it("modo do formulário: manual (nota digitada) e sem nota", async () => {
    repo.findFormsForConsolidation.mockResolvedValue([form(FORM1, { settings: { evaluation: { scoringMode: "none", requireManualFinalGrade: true, maxScore: 10 } } })]);
    expect((await getConsolidatedResultService(EVENT, P1, FA1)).gradeMode).toBe("manual");
    repo.findFormsForConsolidation.mockResolvedValue([form(FORM1, { settings: { evaluation: { scoringMode: "none", maxScore: 10 } } })]);
    expect((await getConsolidatedResultService(EVENT, P1, FA1)).gradeMode).toBe("none");
  });

  it("ponderada sem pesos cadastrados cai na simples e avisa", async () => {
    repo.findEventForConsolidation.mockResolvedValue(event({ method: "weightedMean" }));
    const out = await getConsolidatedResultService(EVENT, P1, FA1);
    expect(out).toMatchObject({ method: "weightedMean", effectiveMethod: "simpleMean", weightsFallback: true });
  });
});
