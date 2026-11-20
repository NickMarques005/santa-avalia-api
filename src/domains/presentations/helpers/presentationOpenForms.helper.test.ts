import { describe, expect, it } from "vitest";
import { countOpenFormsByProject, listOpenFormPairs } from "./presentationOpenForms.helper";

const projects = [
  { _id: "p1", formIds: ["f1", "f2"], formEvaluators: [{ formId: "f1" }] },
  { _id: "p2", formIds: ["f1", "f3"], formEvaluators: [] },
];

describe("listOpenFormPairs", () => {
  it("aberto = sem designação e sem avaliação no par, na ordem dos projetos e forms", () => {
    const evaluations = [{ projectId: "p2", formId: "f3" }]; // ex.: convite externo já ocupa p2×f3
    expect(listOpenFormPairs(projects, evaluations)).toEqual([
      { projectId: "p1", formId: "f2" },
      { projectId: "p2", formId: "f1" },
    ]);
  });

  it("conta por projeto só o que ainda não virou avaliação", () => {
    const counts = countOpenFormsByProject(projects, []);
    expect(counts.get("p1")).toBe(1);
    expect(counts.get("p2")).toBe(2);
  });
});
