import { describe, expect, it } from "vitest";
import { collectGroupEmails, conflictKey, findConflictedPairs, isEmailInGroup, normalizeEmail } from "./evaluatorConflict.helper";

describe("normalizeEmail / collectGroupEmails", () => {
  it("apara e ignora a caixa; vazio/nulo vira string vazia", () => {
    expect(normalizeEmail("  Ana.Silva@Escola.EDU.br ")).toBe("ana.silva@escola.edu.br");
    expect(normalizeEmail(null)).toBe("");
    expect(normalizeEmail(undefined)).toBe("");
  });

  it("integrante sem e-mail não entra no conjunto", () => {
    const emails = collectGroupEmails([{ email: "A@x.com" }, { email: "" }, { email: null }, {}, { email: "  b@x.com " }]);
    expect([...emails].sort()).toEqual(["a@x.com", "b@x.com"]);
    expect(collectGroupEmails(undefined).size).toBe(0);
  });
});

describe("isEmailInGroup", () => {
  const group = [{ email: "Aluno@Escola.com" }, { email: null }];

  it("casa sem distinguir caixa e espaços", () => {
    expect(isEmailInGroup("aluno@escola.com", group)).toBe(true);
    expect(isEmailInGroup("  ALUNO@ESCOLA.COM  ", group)).toBe(true);
  });

  it("e-mail diferente, vazio ou nulo nunca casa (nem com integrante sem e-mail)", () => {
    expect(isEmailInGroup("outro@escola.com", group)).toBe(false);
    expect(isEmailInGroup("", group)).toBe(false);
    expect(isEmailInGroup(null, group)).toBe(false);
    expect(isEmailInGroup("aluno@escola.com", [])).toBe(false);
    expect(isEmailInGroup("aluno@escola.com", undefined)).toBe(false);
  });

  it("não casa por prefixo/sufixo (comparação exata)", () => {
    expect(isEmailInGroup("aluno@escola.com.br", group)).toBe(false);
    expect(isEmailInGroup("xaluno@escola.com", group)).toBe(false);
  });
});

describe("findConflictedPairs", () => {
  const groupMembersByProject = new Map([
    ["p1", [{ email: "aluno1@escola.com" }]],
    ["p2", [{ email: "aluno2@escola.com" }, { email: "prof@escola.com" }]],
    ["p3", []],
  ]);
  const emailByUserId = new Map<string, string | null>([
    ["u1", "ALUNO1@escola.com"],
    ["u2", "aluno2@escola.com"],
    ["u3", "externo@outra.com"],
    ["u4", null],
    ["prof", "prof@escola.com"],
  ]);

  it("marca só os pares projeto×avaliador cujo e-mail está no grupo daquele projeto", () => {
    const conflicts = findConflictedPairs({
      assignments: [
        { projectId: "p1", evaluatorIds: ["u1", "u3"] }, // u1 é do grupo de p1
        { projectId: "p2", evaluatorIds: ["u1", "u2", "prof"] }, // u2 e prof são do grupo de p2; u1 NÃO
        { projectId: "p3", evaluatorIds: ["u1", "u2"] }, // grupo vazio
      ],
      groupMembersByProject,
      emailByUserId,
    });

    expect([...conflicts].sort()).toEqual([conflictKey("p1", "u1"), conflictKey("p2", "prof"), conflictKey("p2", "u2")].sort());
  });

  it("avaliador sem e-mail ou desconhecido nunca conflita", () => {
    const conflicts = findConflictedPairs({
      assignments: [{ projectId: "p1", evaluatorIds: ["u4", "fantasma"] }],
      groupMembersByProject,
      emailByUserId,
    });
    expect(conflicts.size).toBe(0);
  });

  it("o mesmo avaliador em dois projetos só conflita onde é do grupo", () => {
    const conflicts = findConflictedPairs({
      assignments: [
        { projectId: "p1", evaluatorIds: ["u1"] },
        { projectId: "p2", evaluatorIds: ["u1"] },
      ],
      groupMembersByProject,
      emailByUserId,
    });
    expect(conflicts.has(conflictKey("p1", "u1"))).toBe(true);
    expect(conflicts.has(conflictKey("p2", "u1"))).toBe(false);
  });

  it("projeto sem entrada no mapa (sem grupo carregado) não conflita", () => {
    expect(findConflictedPairs({ assignments: [{ projectId: "px", evaluatorIds: ["u1"] }], groupMembersByProject, emailByUserId }).size).toBe(0);
  });
});
