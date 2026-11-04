import { describe, expect, it } from "vitest";
import {
  buildPublicEventFilter,
  resolveAllowedVisibilities,
  resolveDisplayFlags,
  toPublicEventStatus,
} from "./publicVisibility.helper";

// Prova a matriz de visibilidade da área pública (event.structure.types.ts): o que cada
// visitante enxerga em lista e em acesso direto, e que rascunho/cancelado/private nunca entram.

const visibilitiesOf = (filter: Record<string, unknown>) =>
  (filter["settings.visibility"] as { $in: string[] }).$in;

describe("toPublicEventStatus", () => {
  it("para o público encerrado e concluído são o mesmo estado: terminado", () => {
    expect(toPublicEventStatus("closed")).toBe("completed");
    expect(toPublicEventStatus("completed")).toBe("completed");
    expect(toPublicEventStatus("in_progress")).toBe("in_progress");
    expect(toPublicEventStatus("upcoming")).toBe("upcoming");
  });
});

describe("resolveAllowedVisibilities", () => {
  it("anônimo em lista: só public", () => {
    expect(resolveAllowedVisibilities({ authenticated: false }, "list")).toEqual(["public"]);
  });

  it("logado em lista: public + internal", () => {
    expect(resolveAllowedVisibilities({ authenticated: true }, "list")).toEqual(["public", "internal"]);
  });

  it("acesso direto soma unlisted (anônimo e logado), mas internal só para logado", () => {
    expect(resolveAllowedVisibilities({ authenticated: false }, "detail")).toEqual(["public", "unlisted"]);
    expect(resolveAllowedVisibilities({ authenticated: true }, "detail")).toEqual([
      "public",
      "internal",
      "unlisted",
    ]);
  });

  it("private nunca é alcançável, em nenhuma combinação", () => {
    for (const authenticated of [false, true]) {
      for (const mode of ["list", "detail"] as const) {
        expect(resolveAllowedVisibilities({ authenticated }, mode)).not.toContain("private");
      }
    }
  });
});

describe("buildPublicEventFilter", () => {
  const filter = buildPublicEventFilter({ viewer: { authenticated: false }, mode: "list" });

  it("exige evento publicado, não apagado e não arquivado", () => {
    expect(filter.isPublished).toBe(true);
    expect(filter.isDeleted).toEqual({ $ne: true });
    expect(filter.isArchived).toEqual({ $ne: true });
  });

  it("por padrão só os status públicos: nunca rascunho nem cancelado", () => {
    // "completed" público cobre o encerrado (`closed`) e o concluído (`completed`) gravados no evento
    expect(filter.status).toEqual({ $in: ["upcoming", "in_progress", "closed", "completed"] });
    const statuses = (filter.status as { $in: string[] }).$in;
    expect(statuses).not.toContain("draft");
    expect(statuses).not.toContain("cancelled");
  });

  it("aplica a visibilidade do visitante", () => {
    expect(visibilitiesOf(filter)).toEqual(["public"]);
    expect(
      visibilitiesOf(buildPublicEventFilter({ viewer: { authenticated: true }, mode: "list" })),
    ).toEqual(["public", "internal"]);
  });

  it("restringe a um subconjunto de status e descarta os não públicos", () => {
    const inProgress = buildPublicEventFilter({
      viewer: { authenticated: false },
      mode: "list",
      statuses: ["in_progress"],
    });
    expect(inProgress.status).toEqual({ $in: ["in_progress"] });

    const mixed = buildPublicEventFilter({
      viewer: { authenticated: false },
      mode: "list",
      statuses: ["draft", "completed", "cancelled"],
    });
    expect(mixed.status).toEqual({ $in: ["closed", "completed"] });

    const onlyHidden = buildPublicEventFilter({
      viewer: { authenticated: false },
      mode: "list",
      statuses: ["draft"],
    });
    expect(onlyHidden.status).toEqual({ $in: [] }); // não casa com nada
  });
});

describe("resolveDisplayFlags", () => {
  it("ausente = tudo visível (default dos eventos)", () => {
    expect(resolveDisplayFlags(undefined)).toEqual({
      showProjects: true,
      showDisciplines: true,
      showMembers: true,
    });
    expect(resolveDisplayFlags({})).toEqual({
      showProjects: true,
      showDisciplines: true,
      showMembers: true,
    });
  });

  it("só `false` explícito esconde", () => {
    expect(resolveDisplayFlags({ showProjects: false, showMembers: true })).toEqual({
      showProjects: false,
      showDisciplines: true,
      showMembers: true,
    });
  });
});
