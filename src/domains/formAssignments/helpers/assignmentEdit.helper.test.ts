import { describe, expect, it } from "vitest";
import { describeAssignmentChanges, diffAssignedEvaluators, getPublishedAssignmentEventBlock, resolveAccessModeChange } from "./assignmentEdit.helper";

const ev = (userId: string, name: string, scheduledAt: string | null = null) => ({ userId, name, scheduledAt });

describe("getPublishedAssignmentEventBlock", () => {
  it.each([
    ["completed", {}],
    ["cancelled", {}],
    ["in_progress", { isArchived: true }],
  ])("evento %s %j ⇒ bloqueia", (status, extra) => {
    expect(getPublishedAssignmentEventBlock({ status, ...extra })).toEqual(expect.any(String));
  });

  it.each(["draft", "upcoming", "in_progress"])("evento %s aberto ⇒ libera", (status) => {
    expect(getPublishedAssignmentEventBlock({ status })).toBeNull();
  });

  it("sem evento (chamada interna) ⇒ libera", () => {
    expect(getPublishedAssignmentEventBlock(null)).toBeNull();
    expect(getPublishedAssignmentEventBlock(undefined)).toBeNull();
  });
});

describe("diffAssignedEvaluators", () => {
  it("separa quem entrou, quem saiu e quem mudou de horário", () => {
    const diff = diffAssignedEvaluators(
      [ev("a", "Ana", "2026-10-10T14:00:00.000Z"), ev("b", "Bia"), ev("c", "Caio", "2026-10-10T15:00:00.000Z")],
      [ev("a", "Ana", "2026-10-10T15:30:00.000Z"), ev("c", "Caio", "2026-10-10T15:00:00.000Z"), ev("d", "Davi")],
    );

    expect(diff.added.map((e) => e.userId)).toEqual(["d"]);
    expect(diff.removed.map((e) => e.userId)).toEqual(["b"]);
    expect(diff.rescheduled).toHaveLength(1);
    expect(diff.rescheduled[0]).toMatchObject({ from: new Date("2026-10-10T14:00:00.000Z"), to: new Date("2026-10-10T15:30:00.000Z") });
  });

  it("mesmo instante em Date e em ISO não conta como mudança; tirar o horário conta", () => {
    const diff = diffAssignedEvaluators(
      [ev("a", "Ana", "2026-10-10T14:00:00.000Z"), ev("b", "Bia", "2026-10-10T14:00:00.000Z")],
      [{ userId: "a", name: "Ana", scheduledAt: new Date("2026-10-10T14:00:00.000Z") }, ev("b", "Bia", null)],
    );

    expect(diff.rescheduled).toHaveLength(1);
    expect(diff.rescheduled[0]).toMatchObject({ evaluator: { userId: "b" }, to: null });
  });

  it("compara userId como string (ObjectId vs string)", () => {
    const oid = { toString: () => "507f1f77bcf86cd799439011" };
    const diff = diffAssignedEvaluators([{ userId: oid, name: "Ana" }], [ev("507f1f77bcf86cd799439011", "Ana")]);
    expect(diff).toEqual({ added: [], removed: [], rescheduled: [] });
  });
});

describe("describeAssignmentChanges", () => {
  const empty = { added: [], removed: [], rescheduled: [] };

  it("sem mudança relevante ⇒ vazio", () => {
    expect(describeAssignmentChanges({ diff: empty, accessMode: { from: "open", to: "open" } })).toEqual([]);
  });

  it("descreve entrada, saída, horário, modo e restrição à sessão", () => {
    const diff = diffAssignedEvaluators(
      [ev("a", "Ana", "2026-10-10T17:00:00.000Z"), ev("b", "Bia")],
      [ev("a", "Ana", "2026-10-10T18:30:00.000Z"), ev("d", "Davi")],
    );
    const parts = describeAssignmentChanges({
      diff,
      accessMode: { from: "restricted", to: "open" },
      restrictedToSessionPeriod: { from: true, to: false },
      timezone: "UTC",
    });

    expect(parts).toEqual([
      "Davi foi adicionado(a) como avaliador(a)",
      "Bia foi removido(a) dos avaliadores",
      "horário de Ana: 10/10 às 17:00 → 10/10 às 18:30",
      "modo de acesso: restrito → aberto",
      "avaliação liberada fora do horário da sessão",
    ]);
  });

  it("horário removido aparece como 'sem horário'", () => {
    const diff = diffAssignedEvaluators([ev("a", "Ana", "2026-10-10T17:00:00.000Z")], [ev("a", "Ana", null)]);
    expect(describeAssignmentChanges({ diff, timezone: "UTC" })).toEqual(["horário de Ana: 10/10 às 17:00 → sem horário"]);
  });
});

describe("resolveAccessModeChange", () => {
  const draft = { projectPublished: false };
  const published = { projectPublished: true, event: { status: "in_progress" } };

  it("mesmo modo ⇒ unchanged (accessMode ausente = restrito)", () => {
    expect(resolveAccessModeChange({ accessMode: null }, "restricted", draft)).toEqual({ kind: "unchanged" });
  });

  it("restrito sem avaliador: rascunho muda, publicado pula", () => {
    expect(resolveAccessModeChange({ accessMode: "open", gradedEvaluators: [] }, "restricted", draft)).toEqual({
      kind: "update",
      accessMode: "restricted",
    });
    expect(resolveAccessModeChange({ accessMode: "open", gradedEvaluators: [] }, "restricted", published).kind).toBe("skip");
    expect(resolveAccessModeChange({ accessMode: "open", gradedEvaluators: [{}] }, "restricted", published).kind).toBe("update");
  });

  it("aberto acima do limite sobe o limite até os avaliadores atuais", () => {
    const twelve = Array.from({ length: 12 }, () => ({}));
    expect(resolveAccessModeChange({ accessMode: "restricted", gradedEvaluators: twelve }, "open", draft)).toEqual({
      kind: "update",
      accessMode: "open",
      openEvaluatorsLimit: 12,
    });
    expect(
      resolveAccessModeChange({ accessMode: "restricted", gradedEvaluators: [{}], openEvaluatorsLimit: 5 }, "open", draft),
    ).toEqual({ kind: "update", accessMode: "open" });
  });

  it("projeto publicado com evento encerrado/arquivado ⇒ pula", () => {
    expect(resolveAccessModeChange({ accessMode: "restricted" }, "open", { projectPublished: true, event: { status: "completed" } }).kind).toBe("skip");
    expect(resolveAccessModeChange({ accessMode: "restricted" }, "open", { projectPublished: false, event: { status: "completed" } }).kind).toBe("update");
  });
});
