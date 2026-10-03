import { describe, expect, it } from "vitest";
import { conflictKey } from "@domains/evaluations/utils/evaluatorConflict.helper";
import { buildEvaluatorConflictItems } from "./evaluatorConflictReadiness.helper";

const projectName = new Map([
  ["p1", "Horta Solar"],
  ["p2", "Robô Reciclador"],
]);

describe("buildEvaluatorConflictItems", () => {
  it("sem conflitos ⇒ nenhum item", () => {
    expect(buildEvaluatorConflictItems([{ projectId: "p1", gradedEvaluators: [{ userId: "u1", name: "Ana" }] }], new Set(), projectName)).toEqual([]);
  });

  it("um item por par projeto×avaliador, com o nome do avaliador e do projeto", () => {
    const items = buildEvaluatorConflictItems(
      [
        { projectId: "p1", gradedEvaluators: [{ userId: "u1", name: "Ana" }, { userId: "u2", name: "Bia" }] },
        { projectId: "p2", gradedEvaluators: [{ userId: "u1", name: "Ana" }] },
      ],
      new Set([conflictKey("p1", "u1"), conflictKey("p2", "u1")]),
      projectName,
    );

    expect(items).toEqual([
      { id: "p1:u1", name: "Ana", detail: "Horta Solar" },
      { id: "p2:u1", name: "Ana", detail: "Robô Reciclador" },
    ]);
  });

  it("o mesmo avaliador em 2 vínculos do mesmo projeto não duplica a linha", () => {
    const items = buildEvaluatorConflictItems(
      [
        { projectId: "p1", gradedEvaluators: [{ userId: "u1", name: "Ana" }] },
        { projectId: "p1", gradedEvaluators: [{ userId: "u1", name: "Ana" }] },
      ],
      new Set([conflictKey("p1", "u1")]),
      projectName,
    );

    expect(items).toHaveLength(1);
  });

  it("projeto fora do mapa de nomes cai para o id; avaliador sem nome cai para o id", () => {
    const items = buildEvaluatorConflictItems([{ projectId: "px", gradedEvaluators: [{ userId: "u9", name: null }] }], new Set([conflictKey("px", "u9")]), projectName);

    expect(items).toEqual([{ id: "px:u9", name: "u9", detail: "px" }]);
  });

  it("ignora avaliadores que não estão em conflito (mesmo no projeto do conflito)", () => {
    const items = buildEvaluatorConflictItems(
      [{ projectId: "p1", gradedEvaluators: [{ userId: "u1", name: "Ana" }, { userId: "u2", name: "Bia" }] }],
      new Set([conflictKey("p1", "u2")]),
      projectName,
    );

    expect(items.map((i) => i.name)).toEqual(["Bia"]);
  });
});
