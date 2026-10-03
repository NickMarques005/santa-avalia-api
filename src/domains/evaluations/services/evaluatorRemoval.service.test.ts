import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Limpeza ao sair/ser removido do evento (Fase 4a-5), com repositórios SUBSTITUÍDOS: prova o que é apagado, o que é
 * preservado (concluídas e o peso delas), a ordem (avaliações antes dos vínculos) e que falha nunca propaga.
 */

const state = vi.hoisted(() => ({
  log: [] as string[],
  deletedPending: 0,
  closedInProgress: 0,
  assignmentIds: [] as string[],
  withCompleted: new Set<string>(),
  pulled: [] as string[][],
  progress: [] as string[],
  failOn: null as string | null,
}));

const guard = (step: string) => {
  state.log.push(step);
  if (state.failOn === step) throw new Error(`falha em ${step}`);
};

vi.mock("../repositories/evaluations.repository", () => ({
  EvaluationsRepository: {
    deletePendingByEvaluatorForEvent: vi.fn(async (_event: string, _user: string, statuses: string[]) => {
      guard("deletePending");
      state.log.push(`pendingStatuses:${statuses.join(",")}`);
      return state.deletedPending;
    }),
    closeInProgressByEvaluatorForEvent: vi.fn(async () => {
      guard("closeInProgress");
      return state.closedInProgress;
    }),
    findFormAssignmentIdsWithStatuses: vi.fn(async (ids: string[], statuses: string[]) => {
      guard("findCompleted");
      state.log.push(`completedQuery:${ids.join(",")}|${statuses.join(",")}`);
      return state.withCompleted;
    }),
  },
}));
vi.mock("@domains/formAssignments/repositories/formAssignment.repository", () => ({
  FormAssignmentRepository: {
    findIdsByEvaluator: vi.fn(async () => {
      guard("findAssignments");
      return state.assignmentIds;
    }),
    pullEvaluator: vi.fn(async (ids: string[]) => {
      guard("pull");
      state.pulled.push(ids);
      return ids.length;
    }),
  },
}));
vi.mock("@domains/events/services/eventProgress.service", () => ({
  scheduleEventProgress: vi.fn((eventId: string) => {
    state.progress.push(eventId);
  }),
}));

import { releaseEvaluationsOfRemovedEvaluator } from "./evaluatorRemoval.service";

beforeEach(() => {
  state.log = [];
  state.deletedPending = 0;
  state.closedInProgress = 0;
  state.assignmentIds = [];
  state.withCompleted = new Set();
  state.pulled = [];
  state.progress = [];
  state.failOn = null;
});

describe("releaseEvaluationsOfRemovedEvaluator", () => {
  it("apaga só as pendentes (scheduled/available) e fecha as em andamento; concluídas não são tocadas", async () => {
    state.deletedPending = 2;
    state.closedInProgress = 1;

    const result = await releaseEvaluationsOfRemovedEvaluator("event-1", "user-1");

    expect(state.log).toContain("pendingStatuses:scheduled,available");
    expect(result).toMatchObject({ deletedPending: 2, closedInProgress: 1 });
  });

  it("sai de gradedEvaluators SÓ dos vínculos sem avaliação concluída válida (a concluída guarda o peso dela)", async () => {
    state.assignmentIds = ["fa-1", "fa-2", "fa-3"];
    state.withCompleted = new Set(["fa-2"]);

    const result = await releaseEvaluationsOfRemovedEvaluator("event-1", "user-1");

    expect(state.pulled).toEqual([["fa-1", "fa-3"]]);
    expect(state.log).toContain("completedQuery:fa-1,fa-2,fa-3|completed");
    expect(result?.pulledAssignments).toBe(2);
  });

  it("avaliações primeiro, vínculos depois (a falha no meio nunca deixa um vínculo sem a avaliação já tratada)", async () => {
    state.assignmentIds = ["fa-1"];

    await releaseEvaluationsOfRemovedEvaluator("event-1", "user-1");

    const order = ["deletePending", "closeInProgress", "findAssignments", "findCompleted", "pull"];
    expect(state.log.filter((step) => order.includes(step))).toEqual(order);
  });

  it("agenda o progresso agregado só quando algo mudou nas avaliações", async () => {
    await releaseEvaluationsOfRemovedEvaluator("event-1", "user-1");
    expect(state.progress).toEqual([]);

    state.deletedPending = 1;
    await releaseEvaluationsOfRemovedEvaluator("event-1", "user-1");
    expect(state.progress).toEqual(["event-1"]);

    state.deletedPending = 0;
    state.closedInProgress = 3;
    await releaseEvaluationsOfRemovedEvaluator("event-1", "user-2");
    expect(state.progress).toEqual(["event-1", "event-1"]);
  });

  it("usuário sem vínculos: não falha e não puxa nada", async () => {
    const result = await releaseEvaluationsOfRemovedEvaluator("event-1", "user-1");

    expect(result).toEqual({ deletedPending: 0, closedInProgress: 0, pulledAssignments: 0 });
  });

  it.each(["deletePending", "closeInProgress", "findAssignments", "findCompleted", "pull"])(
    "falha em %s ⇒ devolve null e NUNCA propaga (a remoção do membro já foi persistida)",
    async (step) => {
      state.assignmentIds = ["fa-1"];
      state.failOn = step;
      const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

      await expect(releaseEvaluationsOfRemovedEvaluator("event-1", "user-1")).resolves.toBeNull();
      expect(spy).toHaveBeenCalled();
      spy.mockRestore();
    },
  );
});
