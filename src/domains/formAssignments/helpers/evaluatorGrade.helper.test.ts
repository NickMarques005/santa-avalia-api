import { describe, expect, it } from "vitest";
import { assertEvaluatorsCanGrade, findMembersWithoutGrade } from "./evaluatorGrade.helper";

const event = {
  settings: { roles: { avaliador: { canGrade: true }, gerente: { canGrade: false } } },
  members: [
    { id: "m1", uid: "u1", name: "Ana", role: "avaliador" },
    { id: "m2", uid: "u2", name: "Bia", role: "gerente" },
    { id: "m3", uid: "u3", name: "Caio", role: "gerente", isOrganizer: true },
  ],
} as any;

describe("evaluatorGrade.helper", () => {
  it("lista só quem NÃO pode avaliar; organizador sempre pode", () => {
    expect(findMembersWithoutGrade(event, ["m1", "m2", "m3"])).toEqual(["Bia"]);
  });

  it("ignora id fora do evento (outra validação cuida disso)", () => {
    expect(findMembersWithoutGrade(event, ["fora"])).toEqual([]);
  });

  it("assert lança EVALUATOR_CANNOT_GRADE com o nome", () => {
    expect(() => assertEvaluatorsCanGrade(event, ["m2"])).toThrowError(/Bia/);
    try {
      assertEvaluatorsCanGrade(event, ["m2"]);
    } catch (err: any) {
      expect(err.code).toBe("EVALUATOR_CANNOT_GRADE");
      expect(err.statusCode).toBe(400);
    }
  });

  it("sem evento carregado ou sem ids, não valida", () => {
    expect(() => assertEvaluatorsCanGrade(null, ["m2"])).not.toThrow();
    expect(() => assertEvaluatorsCanGrade(event, [])).not.toThrow();
    expect(() => assertEvaluatorsCanGrade(event, ["m1"])).not.toThrow();
  });
});
