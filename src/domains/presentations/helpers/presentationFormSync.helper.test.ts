import { describe, expect, it } from "vitest";
import { computeFormContentHash, isPresentationCopyOutdated } from "./presentationFormSync.helper";

const form = {
  title: "Banca",
  description: "",
  sections: [{ _id: "s1", title: "A", questions: [{ _id: "q1", question: "Nota?", type: "rating" }] }],
  scoring: { maxScore: 10 },
  settings: { evaluation: { scoringMode: "calculated", allowGeneralComment: true } },
};
const origin = { ...form, status: "published", updatedAt: "2026-11-10T10:00:00Z" };

describe("computeFormContentHash", () => {
  it("é estável à ordem das chaves e ignora _id/datas", () => {
    const reordered = {
      settings: { evaluation: { allowGeneralComment: true, scoringMode: "calculated" } },
      scoring: { maxScore: 10 },
      sections: [{ questions: [{ type: "rating", question: "Nota?", _id: "outro" }], title: "A", _id: "x" }],
      description: "",
      title: "Banca",
    };
    expect(computeFormContentHash(reordered)).toBe(computeFormContentHash(form));
  });

  it("ignora allowGeneralComment (a apresentação sobrescreve)", () => {
    const changed = { ...form, settings: { evaluation: { scoringMode: "calculated", allowGeneralComment: false } } };
    expect(computeFormContentHash(changed)).toBe(computeFormContentHash(form));
  });

  it("muda quando uma pergunta muda", () => {
    const changed = { ...form, sections: [{ title: "A", questions: [{ question: "Nota final?", type: "rating" }] }] };
    expect(computeFormContentHash(changed)).not.toBe(computeFormContentHash(form));
  });
});

describe("isPresentationCopyOutdated", () => {
  const hash = computeFormContentHash(form);

  it("com hash: compara conteúdo", () => {
    expect(isPresentationCopyOutdated({ originContentHash: hash }, origin)).toBe(false);
    expect(isPresentationCopyOutdated({ originContentHash: hash }, { ...origin, title: "Banca 2" })).toBe(true);
  });

  it("sem hash (cópia antiga): compara datas", () => {
    expect(isPresentationCopyOutdated({ createdAt: "2026-11-11T10:00:00Z" }, origin)).toBe(false);
    expect(isPresentationCopyOutdated({ createdAt: "2026-11-09T10:00:00Z" }, origin)).toBe(true);
  });

  it("origem indisponível nunca é desatualizada", () => {
    expect(isPresentationCopyOutdated({ originContentHash: "x" }, null)).toBe(false);
    expect(isPresentationCopyOutdated({ originContentHash: "x" }, { ...origin, isDeleted: true })).toBe(false);
    expect(isPresentationCopyOutdated({ originContentHash: "x" }, { ...origin, status: "archived" })).toBe(false);
  });
});
