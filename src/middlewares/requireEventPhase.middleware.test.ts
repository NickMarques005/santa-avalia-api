import { describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";
import { requireEventNotFinished, requireEventNotStarted, requireProjectEditsOpen } from "./requireEventPhase.middleware";

const run = (guard: ReturnType<typeof requireEventNotFinished>, status: string) => {
  const next = vi.fn() as unknown as NextFunction;
  guard({ event: { status } } as unknown as Request, {} as Response, next);
  return (next as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as { code?: string; message?: string } | undefined;
};

describe("requireEventNotFinished", () => {
  it.each(["draft", "upcoming", "in_progress"])("deixa passar com o evento %s", (status) => {
    expect(run(requireEventNotFinished("alterar X"), status)).toBeUndefined();
  });

  it.each(["closed", "completed", "cancelled"])("barra com o evento %s (EVENT_CLOSED)", (status) => {
    const err = run(requireEventNotFinished("alterar X"), status);
    expect(err?.code).toBe("EVENT_CLOSED");
    expect(err?.message).toContain("não é possível alterar X");
  });
});

describe("requireEventNotStarted", () => {
  it.each(["draft", "upcoming"])("deixa passar com o evento %s", (status) => {
    expect(run(requireEventNotStarted("alterar Y"), status)).toBeUndefined();
  });

  it("barra com o evento em andamento (EVENT_STARTED)", () => {
    expect(run(requireEventNotStarted("alterar Y"), "in_progress")?.code).toBe("EVENT_STARTED");
  });

  it.each(["closed", "completed", "cancelled"])("barra com o evento %s (EVENT_CLOSED)", (status) => {
    expect(run(requireEventNotStarted("alterar Y"), status)?.code).toBe("EVENT_CLOSED");
  });
});

describe("requireProjectEditsOpen", () => {
  const runWith = (settings: unknown) => {
    const next = vi.fn() as unknown as NextFunction;
    requireProjectEditsOpen("editar o projeto")({ event: { settings } } as unknown as Request, {} as Response, next);
    return (next as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as { code?: string; message?: string } | undefined;
  };

  it("sem prazo, ou com a edição liberada: passa", () => {
    expect(runWith(undefined)).toBeUndefined();
    expect(runWith({ submissions: { deadline: "2000-01-01", allowEditsAfterDeadline: true } })).toBeUndefined();
  });

  it("prazo vencido sem liberação: 409 PROJECT_EDIT_DEADLINE_PASSED com a ação e a dica", () => {
    const err = runWith({ submissions: { deadline: "2000-01-01" } });
    expect(err?.code).toBe("PROJECT_EDIT_DEADLINE_PASSED");
    expect(err?.message).toContain("não é possível editar o projeto");
    expect(err?.message).toContain("Configurações do evento");
  });

  it("prazo no futuro: passa", () => {
    expect(runWith({ submissions: { deadline: "2999-01-01" } })).toBeUndefined();
  });
});
