import { beforeEach, describe, expect, it, vi } from "vitest";

/** `GET .../projects/:projectId/result`: gestão vê tudo; o avaliador só o resumo do que avaliou, com o evento terminado e a configuração ligada. */

const getProjectResultService = vi.hoisted(() => vi.fn());
const hasCompletedOnProject = vi.hoisted(() => vi.fn());
const resolveUserObjectId = vi.hoisted(() => vi.fn());
const handleSuccess = vi.hoisted(() => vi.fn());

// hasMemberCompletedProjectService fica real: usa o repository e o resolveUserObjectId simulados abaixo.
vi.mock("../services/consolidation.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/consolidation.service")>()),
  getProjectResultService,
  getEventResultsService: vi.fn(),
  getConsolidatedResultService: vi.fn(),
}));
vi.mock("../repositories/evaluations.repository", () => ({ EvaluationsRepository: { hasCompletedOnProject } }));
vi.mock("@utils/helpers/user/resolveUserObjectId.helper", () => ({ resolveUserObjectId }));
vi.mock("@utils/handlers/response/responseHandler", () => ({ handleSuccess }));

import { consolidationController } from "./consolidation.controller";

const FULL_RESULT = {
  projectId: "p1",
  projectName: "Robô",
  status: "final",
  method: "simpleMean",
  finalPercentage: 80,
  displayScore: 8,
  displayMaxScore: 10,
  evaluationsCount: 3,
  rank: 1,
  tied: false,
  rankedCount: 5,
  computedAt: null,
  revised: false,
  revision: 0,
  revisedAt: null,
  closingDisplayScore: null,
  perFormScores: [
    { formAssignmentId: "fa", formId: "f", formTitle: "F", relativeWeight: 100, maxScore: 10, percentage: 80, score: 8, evaluationsCount: 3, discardedCount: 1, outlierEvaluationIds: ["x"] },
  ],
};

const eventWith = (status: string, resultsVisibleToEvaluators: boolean | undefined) => ({
  id: "e1",
  status,
  settings: {
    roles: { avaliador: { canEditEvent: false, canManageMembers: false, canGrade: true }, gerente: { canEditEvent: true, canManageMembers: true, canManageEvaluations: true } },
    evaluation: { resultsVisibleToEvaluators },
  },
  members: [
    { uid: "uid-eval", role: "avaliador" },
    { uid: "uid-mgr", role: "gerente" },
  ],
});

const call = async (uid: string, event: unknown) => {
  const next = vi.fn();
  consolidationController.getProjectResult(
    { params: { eventId: "e1", projectId: "p1" }, event, user: { uid } } as never,
    {} as never,
    next,
  );
  await vi.waitFor(() => expect(handleSuccess.mock.calls.length + next.mock.calls.length).toBeGreaterThan(0));
  return { next, data: handleSuccess.mock.calls.at(-1)?.[0]?.data as Record<string, unknown> | undefined };
};

beforeEach(() => {
  vi.clearAllMocks();
  getProjectResultService.mockResolvedValue(FULL_RESULT);
  resolveUserObjectId.mockResolvedValue("507f1f77bcf86cd799439011");
  hasCompletedOnProject.mockResolvedValue(true);
});

describe("getProjectResult", () => {
  it("quem gerencia avaliações recebe o resultado completo (com revisão, pesos e descartes)", async () => {
    const { data } = await call("uid-mgr", eventWith("in_progress", false));

    expect(data).toEqual(FULL_RESULT);
    expect(hasCompletedOnProject).not.toHaveBeenCalled();
  });

  it("avaliador do projeto, evento terminado e configuração ligada: resumo sem os campos internos", async () => {
    const { data } = await call("uid-eval", eventWith("closed", true));

    expect(data).toMatchObject({ projectId: "p1", displayScore: 8, rank: 1 });
    expect(data).not.toHaveProperty("revised");
    expect((data!.perFormScores as Record<string, unknown>[])[0]).not.toHaveProperty("relativeWeight");
    expect(hasCompletedOnProject).toHaveBeenCalledWith("e1", "p1", "507f1f77bcf86cd799439011");
  });

  it.each([
    ["configuração desligada", eventWith("closed", false), true],
    ["configuração ausente (evento antigo)", eventWith("closed", undefined), true],
    ["evento ainda em andamento", eventWith("in_progress", true), true],
    ["não avaliou este projeto", eventWith("closed", true), false],
  ])("avaliador barrado (403): %s", async (_label, event, evaluated) => {
    hasCompletedOnProject.mockResolvedValue(evaluated);

    const { next } = await call("uid-eval", event);

    expect(handleSuccess).not.toHaveBeenCalled();
    expect(next.mock.calls[0][0]).toMatchObject({ message: "Sem permissão para esta ação no evento." });
    expect(getProjectResultService).not.toHaveBeenCalled();
  });

  it("quem nem é membro: barrado", async () => {
    const { next } = await call("uid-estranho", eventWith("closed", true));

    expect(handleSuccess).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalled();
  });
});
