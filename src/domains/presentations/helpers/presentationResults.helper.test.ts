import { describe, expect, it } from "vitest";
import { computePresentationResults } from "./presentationResults.helper";

const done = (projectId: string, formId: string, finalPercentage: number | null) => ({
  projectId,
  formId,
  status: "completed",
  finalPercentage,
});
const pending = (projectId: string, formId: string) => ({ projectId, formId, status: "available", finalPercentage: null });

describe("computePresentationResults", () => {
  it("média simples por formulário (0–10) e depois entre formulários", () => {
    const [result] = computePresentationResults(
      [{ id: "p1", name: "App", formIds: ["f1", "f2"] }],
      [done("p1", "f1", 80), done("p1", "f1", 90), done("p1", "f2", 70), pending("p1", "f2")],
    );
    expect(result.forms).toEqual([
      { formId: "f1", grade: 8.5, submittedCount: 2, totalCount: 2 },
      { formId: "f2", grade: 7, submittedCount: 1, totalCount: 2 },
    ]);
    expect(result).toMatchObject({ grade: 7.75, submittedCount: 3, totalCount: 4, position: 1 });
  });

  it("converte para a escala da apresentação (maxGrade)", () => {
    const [result] = computePresentationResults(
      [{ id: "p1", name: "App", formIds: ["f1"] }],
      [done("p1", "f1", 80), done("p1", "f1", 75)],
      null,
      100,
    );
    expect(result.forms[0].grade).toBe(77.5);
    expect(result.grade).toBe(77.5);
  });

  it("form sem nota ou sem envio não entra na média; projeto sem nenhuma nota fica sem nota e sem posição", () => {
    const results = computePresentationResults(
      [
        { id: "p1", name: "Com nota", formIds: ["f1", "f2"] },
        { id: "p2", name: "Sem nota", formIds: ["f1"] },
      ],
      [done("p1", "f1", 60), done("p1", "f2", null), pending("p2", "f1")],
    );
    expect(results[0]).toMatchObject({ projectId: "p1", grade: 6, position: 1 });
    expect(results[0].forms[1]).toMatchObject({ grade: null, submittedCount: 1 });
    expect(results[1]).toMatchObject({ projectId: "p2", grade: null, position: null });
  });

  it("ranking por nota desc; empate divide a posição e a seguinte pula", () => {
    const results = computePresentationResults(
      [
        { id: "a", name: "Alfa", formIds: ["f"] },
        { id: "b", name: "Beta", formIds: ["f"] },
        { id: "c", name: "Gama", formIds: ["f"] },
      ],
      [done("a", "f", 70), done("b", "f", 90), done("c", "f", 90)],
    );
    expect(results.map((r) => [r.name, r.position])).toEqual([
      ["Beta", 1],
      ["Gama", 1],
      ["Alfa", 3],
    ]);
  });
it("pesos por formulário: média ponderada; form sem nota sai e os pesos se renormalizam", () => {
    const projects = [
      { id: "p1", name: "Completo", formIds: ["fa", "fb"] },
      { id: "p2", name: "Só A", formIds: ["fa", "fb"] },
    ];
    const weights = new Map([["fa", 60], ["fb", 40]]);
    const results = computePresentationResults(projects, [done("p1", "fa", 100), done("p1", "fb", 50), done("p2", "fa", 70)], weights);
    expect(results.find((r) => r.projectId === "p1")?.grade).toBe(8); // 10*0.6 + 5*0.4
    expect(results.find((r) => r.projectId === "p2")?.grade).toBe(7); // só fa → renormaliza
  });

  it("pesos sem nenhum form com nota pesada voltam à média simples", () => {
    const results = computePresentationResults(
      [{ id: "p", name: "P", formIds: ["fa", "fb"] }],
      [done("p", "fa", 80), done("p", "fb", 60)],
      new Map([["outro", 100]]),
    );
    expect(results[0].grade).toBe(7);
  });
});
