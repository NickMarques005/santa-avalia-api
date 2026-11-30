import { describe, expect, it } from "vitest";
import { resolvePresentationProjectStatus, type PresentationProjectStatusContext } from "./presentationProjectStatus.helper";

const ctx = (over: Partial<PresentationProjectStatusContext> = {}): PresentationProjectStatusContext => ({
  status: "in_progress",
  sequential: false,
  currentProjectId: null,
  presentedProjectIds: new Set(),
  ...over,
});
const tally = (total: number, completed: number, hasOngoing = false) => ({ total, completed, hasOngoing });

describe("resolvePresentationProjectStatus", () => {
  it("rascunho é sempre agendado", () => {
    expect(resolvePresentationProjectStatus("p", tally(0, 0), ctx({ status: "draft" }))).toBe("scheduled");
  });

  it("em andamento: agendado → em avaliação → avaliado", () => {
    expect(resolvePresentationProjectStatus("p", tally(3, 0), ctx())).toBe("scheduled");
    expect(resolvePresentationProjectStatus("p", tally(3, 0, true), ctx())).toBe("in_progress");
    expect(resolvePresentationProjectStatus("p", tally(3, 1), ctx())).toBe("in_progress");
    expect(resolvePresentationProjectStatus("p", tally(3, 3), ctx())).toBe("evaluated");
  });

  it("modo sequencial: a vez vira apresentando/apresentado, mas avaliado vence", () => {
    const seq = ctx({ sequential: true, currentProjectId: "a", presentedProjectIds: new Set(["b", "c"]) });
    expect(resolvePresentationProjectStatus("a", tally(3, 1), seq)).toBe("presenting");
    expect(resolvePresentationProjectStatus("b", tally(3, 1), seq)).toBe("presented");
    expect(resolvePresentationProjectStatus("c", tally(3, 3), seq)).toBe("evaluated");
  });

  it("modo livre ignora a vez", () => {
    expect(resolvePresentationProjectStatus("a", tally(3, 0), ctx({ currentProjectId: "a" }))).toBe("scheduled");
  });

  it("encerrada: avaliado, incompleto ou não avaliado", () => {
    const done = ctx({ status: "finished", sequential: true, currentProjectId: "p" });
    expect(resolvePresentationProjectStatus("p", tally(2, 2), done)).toBe("evaluated");
    expect(resolvePresentationProjectStatus("p", tally(2, 1), done)).toBe("incomplete");
    expect(resolvePresentationProjectStatus("p", tally(2, 0), done)).toBe("not_evaluated");
    expect(resolvePresentationProjectStatus("p", tally(0, 0), done)).toBe("not_evaluated");
  });
});

describe("resolvePresentationProjectStatus — não compareceu", () => {
  it("todas não compareceu → no_show (mesmo encerrada ou na vez)", () => {
    const allNoShow = { total: 0, completed: 0, hasOngoing: false, noShow: 2 };
    expect(resolvePresentationProjectStatus("p", allNoShow, ctx())).toBe("no_show");
    expect(resolvePresentationProjectStatus("p", allNoShow, ctx({ status: "finished" }))).toBe("no_show");
    expect(resolvePresentationProjectStatus("p", allNoShow, ctx({ sequential: true, currentProjectId: "p" }))).toBe("no_show");
  });

  it("parte não compareceu: o resto decide", () => {
    expect(resolvePresentationProjectStatus("p", { total: 1, completed: 1, hasOngoing: false, noShow: 1 }, ctx())).toBe("evaluated");
  });

  it("rascunho continua agendado", () => {
    expect(resolvePresentationProjectStatus("p", { total: 0, completed: 0, hasOngoing: false, noShow: 1 }, ctx({ status: "draft" }))).toBe("scheduled");
  });
});
