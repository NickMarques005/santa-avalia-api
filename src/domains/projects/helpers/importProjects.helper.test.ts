import { describe, expect, it, vi } from "vitest";

const resolve = vi.hoisted(() => vi.fn());
vi.mock("@domains/discipline/services/discipline.services", () => ({
  DisciplineService: { resolveDisciplinesByNameService: resolve },
}));

import { runProjectImport } from "./importProjects.helper";

describe("runProjectImport", () => {
  it("ignora nomes existentes/repetidos sem acento e caixa, mapeia disciplinas e isola falhas", async () => {
    resolve.mockResolvedValue({
      ids: new Map([["matematica", "d1"]]),
      created: ["Matemática"],
      failed: new Map([["quimica", "nome inválido"]]),
    });
    const create = vi.fn(async (item: { name: string }, ids: string[]) => {
      if (item.name === "Quebra") throw new Error("boom");
      return { id: `p-${item.name}`, name: item.name, ids };
    });

    const result = await runProjectImport({
      items: [
        { name: "Robô" },
        { name: "robo " },
        { name: "Solar", disciplineNames: ["MATEMATICA", "Matemática"] },
        { name: "Existente" },
        { name: "Ácido", disciplineNames: ["Química"] },
        { name: "Quebra" },
      ],
      existingNames: ["existente"],
      owner: { eventId: "e1" },
      createdBy: "u1",
      create,
    });

    expect(resolve).toHaveBeenCalledWith({ eventId: "e1" }, ["MATEMATICA", "Matemática", "Química"], "u1");
    expect(result.created.map((c) => c.index)).toEqual([0, 2]);
    expect(create.mock.calls[1]).toEqual([{ name: "Solar" }, ["d1"]]);
    expect(result.skipped.map((s) => s.index)).toEqual([1, 3, 4, 5]);
    expect(result.skipped.find((s) => s.index === 4)?.reason).toContain("Química");
    expect(result.createdDisciplines).toEqual(["Matemática"]);
  });
});
