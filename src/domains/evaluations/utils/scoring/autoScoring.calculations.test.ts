import { describe, expect, it } from "vitest";
import { calculateCheckboxGridPoints, calculateGridPoints } from "./autoScoring.calculations";

// Resposta como os campos do front gravam ({ rowIndex: "rowIndex-colIndex" }) × pesos como o builder grava ("Linha-Coluna").
const grid = { rows: ["Clareza", "Domínio-do tema"], cols: ["Ruim", "Bom"] };
const weights = { "Clareza-Ruim": 0, "Clareza-Bom": 2, "Domínio-do tema-Ruim": 0.5, "Domínio-do tema-Bom": 3 };

describe("pontuação de grid", () => {
  it("multiple_choice_grid casa a célula respondida com o peso por rótulo", () => {
    expect(calculateGridPoints({ 0: "0-1", 1: "1-0" }, weights, grid)).toBe(2.5);
  });

  it("checkbox_grid soma as células marcadas e limita ao máximo", () => {
    expect(calculateCheckboxGridPoints({ 0: ["0-1"], 1: ["1-0", "1-1"] }, weights, grid, 10)).toBe(5.5);
    expect(calculateCheckboxGridPoints({ 0: ["0-1"], 1: ["1-1"] }, weights, grid, 4)).toBe(4);
  });
});
