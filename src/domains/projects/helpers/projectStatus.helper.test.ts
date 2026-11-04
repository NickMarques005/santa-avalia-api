import { describe, expect, it } from "vitest";
import { isEventClosedStatus, resolveProjectStatus } from "./projectStatus.helper";

const tally = (totalEvaluations: number, completedEvaluations: number, hasOngoing = false) => ({
  totalEvaluations,
  completedEvaluations,
  hasOngoing,
});

describe("resolveProjectStatus", () => {
  it("com o evento aberto avança de agendado até avaliado", () => {
    expect(resolveProjectStatus(tally(2, 0), false)).toBe("scheduled");
    expect(resolveProjectStatus(tally(2, 0, true), false)).toBe("in_progress");
    expect(resolveProjectStatus(tally(2, 1), false)).toBe("in_progress");
    expect(resolveProjectStatus(tally(2, 2), false)).toBe("evaluated");
  });

  it("depois do encerramento o resultado é definitivo", () => {
    expect(resolveProjectStatus(tally(2, 2), true)).toBe("evaluated");
    expect(resolveProjectStatus(tally(3, 1), true)).toBe("incomplete");
    expect(resolveProjectStatus(tally(2, 0, true), true)).toBe("not_evaluated");
    expect(resolveProjectStatus(tally(0, 0), true)).toBe("not_evaluated");
  });

  it("projeto sem avaliador nunca conta como avaliado", () => {
    expect(resolveProjectStatus(tally(0, 0), false)).toBe("scheduled");
  });
});

describe("isEventClosedStatus", () => {
  it("considera encerrado e cancelado", () => {
    expect(isEventClosedStatus("completed")).toBe(true);
    expect(isEventClosedStatus("cancelled")).toBe(true);
    expect(isEventClosedStatus("in_progress")).toBe(false);
    expect(isEventClosedStatus(undefined)).toBe(false);
  });
});
