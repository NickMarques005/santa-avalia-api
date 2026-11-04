import { describe, expect, it } from "vitest";
import { rankRecentCollaborators } from "./recentCollaborators.helper";

describe("rankRecentCollaborators", () => {
  it("ordena as pessoas pela entrada mais recente e os eventos de cada uma do mais novo ao mais antigo", () => {
    const ranked = rankRecentCollaborators([
      { userId: "ana", eventId: "e1", at: 100 },
      { userId: "bia", eventId: "e2", at: 300 },
      { userId: "ana", eventId: "e3", at: 200 },
    ]);

    expect(ranked.map((row) => row.userId)).toEqual(["bia", "ana"]);
    expect(ranked[1].events).toEqual([
      { eventId: "e3", at: 200 },
      { eventId: "e1", at: 100 },
    ]);
  });

  it("conta uma vez quem é organizador e membro do mesmo evento, com a data mais nova", () => {
    const [ana] = rankRecentCollaborators([
      { userId: "ana", eventId: "e1", at: 100 },
      { userId: "ana", eventId: "e1", at: 500 },
    ]);

    expect(ana.events).toEqual([{ eventId: "e1", at: 500 }]);
  });

  it("desempata por id para a ordem ser estável", () => {
    const ranked = rankRecentCollaborators([
      { userId: "zeca", eventId: "e1", at: 100 },
      { userId: "ana", eventId: "e1", at: 100 },
    ]);

    expect(ranked.map((row) => row.userId)).toEqual(["ana", "zeca"]);
  });

  it("devolve lista vazia sem vínculos", () => {
    expect(rankRecentCollaborators([])).toEqual([]);
  });
});
