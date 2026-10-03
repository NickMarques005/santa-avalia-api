import { describe, expect, it } from "vitest";
import { parseEvaluationStatuses } from "./parseEvaluationStatuses.helper";

describe("parseEvaluationStatuses", () => {
  it("lista separada por vírgula vira array validado, aparado e sem repetidos", () => {
    expect(parseEvaluationStatuses("available,in_progress")).toEqual(["available", "in_progress"]);
    expect(parseEvaluationStatuses(" available , in_progress ,available")).toEqual(["available", "in_progress"]);
    expect(parseEvaluationStatuses("completed")).toEqual(["completed"]);
  });

  it("ausente, vazio ou só vírgulas ⇒ undefined (sem filtro)", () => {
    expect(parseEvaluationStatuses(undefined)).toBeUndefined();
    expect(parseEvaluationStatuses("")).toBeUndefined();
    expect(parseEvaluationStatuses("   ")).toBeUndefined();
    expect(parseEvaluationStatuses(",,")).toBeUndefined();
    expect(parseEvaluationStatuses(["available"])).toBeUndefined(); // não-string (query repetida) não é aceita em silêncio como filtro
    expect(parseEvaluationStatuses(42)).toBeUndefined();
  });

  it("nome desconhecido ⇒ 400 listando os inválidos (inclusive o `paused` removido)", () => {
    expect(() => parseEvaluationStatuses("available,paused,xpto")).toThrowError(/paused, xpto/);
    try {
      parseEvaluationStatuses("xpto");
    } catch (err: any) {
      expect(err.statusCode).toBe(400);
    }
  });
});
