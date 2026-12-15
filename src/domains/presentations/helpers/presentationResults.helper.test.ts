import { describe, expect, it } from "vitest";
import { computePresentationResults, formSharesOf, sortPresentationProjectsByGrade } from "./presentationResults.helper";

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
    expect(result).toMatchObject({ grade: 7.75, submittedCount: 3, totalCount: 4 });
    expect(result).not.toHaveProperty("position");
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

  it("form sem nota ou sem envio não entra na média; projeto sem nenhuma nota fica sem nota", () => {
    const results = computePresentationResults(
      [
        { id: "p1", name: "Com nota", formIds: ["f1", "f2"] },
        { id: "p2", name: "Sem nota", formIds: ["f1"] },
      ],
      [done("p1", "f1", 60), done("p1", "f2", null), pending("p2", "f1")],
    );
    expect(results[0]).toMatchObject({ projectId: "p1", grade: 6 });
    expect(results[0].forms[1]).toMatchObject({ grade: null, submittedCount: 1 });
    expect(results[1]).toMatchObject({ projectId: "p2", grade: null });
  });

  it("resultado sai em ordem alfabética, não por nota", () => {
    const results = computePresentationResults(
      [
        { id: "c", name: "Gama", formIds: ["f"] },
        { id: "a", name: "Alfa", formIds: ["f"] },
        { id: "b", name: "Beta", formIds: ["f"] },
      ],
      [done("a", "f", 70), done("b", "f", 90), done("c", "f", 90)],
    );
    expect(results.map((r) => r.name)).toEqual(["Alfa", "Beta", "Gama"]);
  });

  it("ordem por nota da gestão: maior primeiro; sem nota no fim, só com respostas antes dos sem envio", () => {
    const results = computePresentationResults(
      [
        { id: "p1", name: "A sem envio", formIds: ["f1"] },
        { id: "p2", name: "B só coleta", formIds: ["f1"] },
        { id: "p3", name: "C com nota", formIds: ["f1"] },
        { id: "p4", name: "D nota maior", formIds: ["f1"] },
      ],
      [pending("p1", "f1"), done("p2", "f1", null), done("p3", "f1", 50), done("p4", "f1", 90)],
    );
    expect(sortPresentationProjectsByGrade(results).map((r) => r.projectId)).toEqual(["p4", "p3", "p2", "p1"]);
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

describe("formSharesOf", () => {
  const forms = [
    { formId: "f1", grade: 8 },
    { formId: "f2", grade: 6 },
    { formId: "f3", grade: null },
  ];

  it("sem pesos: partes iguais entre os forms com nota; form sem nota fica fora", () => {
    const { shares, weighted } = formSharesOf(forms, null);
    expect(weighted).toBe(false);
    expect([...shares.entries()]).toEqual([["f1", 0.5], ["f2", 0.5]]);
  });

  it("com pesos: renormaliza entre os forms com nota", () => {
    const { shares, weighted } = formSharesOf(forms, new Map([["f1", 30], ["f2", 10], ["f3", 60]]));
    expect(weighted).toBe(true);
    expect(shares.get("f1")).toBeCloseTo(0.75);
    expect(shares.get("f2")).toBeCloseTo(0.25);
    expect(shares.has("f3")).toBe(false);
  });
});

describe("computePresentationResults — não compareceu", () => {
  const noShow = (projectId: string, formId: string) => ({ projectId, formId, status: "no_show", finalPercentage: null });

  it("não compareceu sai do total e o projeto é avaliado pelas que sobraram", () => {
    const [result] = computePresentationResults(
      [{ id: "p1", name: "App", formIds: ["f1"] }],
      [done("p1", "f1", 80), noShow("p1", "f1")],
    );
    expect(result).toMatchObject({ grade: 8, submittedCount: 1, totalCount: 1, noShow: false });
  });

  it("todas não compareceu: sem nota e noShow", () => {
    const results = computePresentationResults(
      [
        { id: "p1", name: "App", formIds: ["f1"] },
        { id: "p2", name: "Bot", formIds: ["f1"] },
      ],
      [noShow("p1", "f1"), noShow("p1", "f1"), done("p2", "f1", 50)],
    );
    expect(results.find((r) => r.projectId === "p1")).toMatchObject({ grade: null, totalCount: 0, noShow: true });
    expect(results.find((r) => r.projectId === "p2")).toMatchObject({ grade: 5, noShow: false });
  });
});
