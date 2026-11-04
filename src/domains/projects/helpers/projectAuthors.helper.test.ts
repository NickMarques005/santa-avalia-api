import { describe, expect, it } from "vitest";
import { collectProjectEmails, isProjectAuthorEmail, matchProjectAuthors, type AuthorProjectRow } from "./projectAuthors.helper";

const project = (projectId: string, emails: (string | null | undefined)[], over: Partial<AuthorProjectRow> = {}): AuthorProjectRow => ({
  projectId,
  name: `Projeto ${projectId}`,
  slug: `projeto-${projectId}`,
  groupMembers: emails.map((email) => ({ email })),
  ...over,
});

describe("collectProjectEmails", () => {
  it("normaliza (minúsculas, sem espaços), deduplica entre projetos e ignora integrante sem e-mail", () => {
    const emails = collectProjectEmails([
      project("p1", ["Ana@Escola.com ", null, "  "]),
      project("p2", ["ana@escola.com", "bia@escola.com", undefined]),
    ]);
    expect(emails.sort()).toEqual(["ana@escola.com", "bia@escola.com"]);
  });

  it("sem projetos ⇒ vazio", () => {
    expect(collectProjectEmails([])).toEqual([]);
  });
});

describe("matchProjectAuthors", () => {
  const accounts = new Map([
    ["ana@escola.com", "u-ana"],
    ["bia@escola.com", "u-bia"],
  ]);

  it("casa pelo e-mail (sem distinção de caixa) e guarda nome/slug do projeto", () => {
    const [p1] = matchProjectAuthors([project("p1", ["ANA@escola.com"])], accounts);
    expect(p1).toEqual({ projectId: "p1", name: "Projeto p1", slug: "projeto-p1", userIds: ["u-ana"] });
  });

  it("integrantes sem conta não entram; projeto sem nenhuma conta fica com userIds vazio", () => {
    const [p1, p2] = matchProjectAuthors([project("p1", ["sem-conta@x.com"]), project("p2", [null])], accounts);
    expect(p1.userIds).toEqual([]);
    expect(p2.userIds).toEqual([]);
  });

  it("duas pessoas do mesmo grupo com conta ⇒ ambas; a mesma conta duas vezes conta uma", () => {
    const [p1] = matchProjectAuthors([project("p1", ["ana@escola.com", "bia@escola.com", "Ana@Escola.com"])], accounts);
    expect(p1.userIds.sort()).toEqual(["u-ana", "u-bia"]);
  });

  it("a mesma conta pode ser autora de projetos diferentes", () => {
    const result = matchProjectAuthors([project("p1", ["ana@escola.com"]), project("p2", ["ana@escola.com"])], accounts);
    expect(result.map((r) => r.userIds)).toEqual([["u-ana"], ["u-ana"]]);
  });

  it("projeto sem slug (antes do backfill) mantém slug null", () => {
    const [p1] = matchProjectAuthors([project("p1", ["ana@escola.com"], { slug: null })], accounts);
    expect(p1.slug).toBeNull();
  });
});

describe("isProjectAuthorEmail", () => {
  const members = [{ email: "Ana@Escola.com" }, { email: null }, {}];

  it("casa sem distinção de caixa e de espaços nas pontas", () => {
    expect(isProjectAuthorEmail(" ana@escola.COM ", members)).toBe(true);
  });

  it("e-mail de fora, vazio ou ausente nunca casa — nem com integrante sem e-mail", () => {
    expect(isProjectAuthorEmail("outra@escola.com", members)).toBe(false);
    expect(isProjectAuthorEmail("", members)).toBe(false);
    expect(isProjectAuthorEmail(null, members)).toBe(false);
    expect(isProjectAuthorEmail(undefined, members)).toBe(false);
  });

  it("grupo vazio/ausente ⇒ false", () => {
    expect(isProjectAuthorEmail("ana@escola.com", [])).toBe(false);
    expect(isProjectAuthorEmail("ana@escola.com", null)).toBe(false);
  });
});
