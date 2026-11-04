import { describe, expect, it } from "vitest";
import { generateEventSlug, generateProjectSlug } from "./generateResourceSlug.helper";
import { resolveSlugOnRename } from "./slugLifecycle.helper";

// Regras do RDN de slugs: hash estável, histórico só após publicação,
// rename trivial não gera redirect e o slug atual nunca fica no histórico.

describe("generateProjectSlug", () => {
  it("normaliza o nome e anexa o hash informado", () => {
    expect(generateProjectSlug("Horta Inteligente — IoT!", "a48dd0dc")).toBe(
      "horta-inteligente-iot-a48dd0dc",
    );
  });

  it("trunca a parte do nome em 60 caracteres sem deixar hífen pendurado", () => {
    const slug = generateProjectSlug("palavra ".repeat(20), "a48dd0dc");
    const base = slug.slice(0, slug.lastIndexOf("-"));
    expect(base.length).toBeLessThanOrEqual(60);
    expect(base.endsWith("-")).toBe(false);
    expect(slug.endsWith("-a48dd0dc")).toBe(true);
  });

  it("usa fallback quando o nome não gera caracteres válidos", () => {
    expect(generateProjectSlug("???", "a48dd0dc")).toBe("projeto-a48dd0dc");
  });

  it("gera hash novo de 8 hex quando não informado", () => {
    expect(generateProjectSlug("Projeto X")).toMatch(/^projeto-x-[0-9a-f]{8}$/);
  });

  it("não altera o comportamento do slug de evento (sem truncar)", () => {
    const longName = "palavra ".repeat(20).trim();
    const slug = generateEventSlug(longName, "a48dd0dc");
    expect(slug.length).toBeGreaterThan(60);
  });
});

describe("resolveSlugOnRename", () => {
  const generate = (name: string, hash: string) => generateProjectSlug(name, hash);

  it("regenera mantendo o hash e arquiva o antigo quando já publicado", () => {
    const r = resolveSlugOnRename({
      currentSlug: "horta-a48dd0dc",
      newName: "Horta Inteligente",
      wasPublished: true,
      generate,
    });
    expect(r).toEqual({
      slug: "horta-inteligente-a48dd0dc",
      slugHistorico: ["horta-a48dd0dc"],
      changed: true,
    });
  });

  it("não arquiva em rascunho (ninguém tem o link)", () => {
    const r = resolveSlugOnRename({
      currentSlug: "horta-a48dd0dc",
      newName: "Horta Inteligente",
      wasPublished: false,
      generate,
    });
    expect(r.slug).toBe("horta-inteligente-a48dd0dc");
    expect(r.slugHistorico).toEqual([]);
    expect(r.changed).toBe(true);
  });

  it("mudança só de caixa/pontuação não gera novo slug nem redirect", () => {
    const r = resolveSlugOnRename({
      currentSlug: "horta-inteligente-a48dd0dc",
      history: ["horta-a48dd0dc"],
      newName: "HORTA  inteligente!",
      wasPublished: true,
      generate,
    });
    expect(r).toEqual({
      slug: "horta-inteligente-a48dd0dc",
      slugHistorico: ["horta-a48dd0dc"],
      changed: false,
    });
  });

  it("voltar a um nome antigo tira o slug atual do histórico e não duplica entradas", () => {
    const r = resolveSlugOnRename({
      currentSlug: "horta-inteligente-a48dd0dc",
      history: ["horta-a48dd0dc"],
      newName: "Horta",
      wasPublished: true,
      generate,
    });
    expect(r.slug).toBe("horta-a48dd0dc");
    expect(r.slugHistorico).toEqual(["horta-inteligente-a48dd0dc"]);
  });

  it("acumula o histórico em renomeações sucessivas", () => {
    const first = resolveSlugOnRename({
      currentSlug: "a-a48dd0dc",
      newName: "B",
      wasPublished: true,
      generate,
    });
    const second = resolveSlugOnRename({
      currentSlug: first.slug,
      history: first.slugHistorico,
      newName: "C",
      wasPublished: true,
      generate,
    });
    expect(second.slug).toBe("c-a48dd0dc");
    expect(second.slugHistorico).toEqual(["a-a48dd0dc", "b-a48dd0dc"]);
  });
});
