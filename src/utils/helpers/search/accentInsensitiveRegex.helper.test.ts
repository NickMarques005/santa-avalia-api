import { describe, expect, it } from "vitest";
import {
  accentInsensitiveRegex,
  buildAccentInsensitivePattern,
} from "./accentInsensitiveRegex.helper";

// Prova que o padrão gerado casa com/sem acento e que o termo do usuário nunca
// vira regex (a classe de caracteres só existe para letras com variantes).
const matches = (term: string, text: string) =>
  new RegExp(buildAccentInsensitivePattern(term), "i").test(text);

describe("buildAccentInsensitivePattern", () => {
  it("casa com e sem acento, nos dois sentidos", () => {
    expect(matches("matematica", "Matemática Aplicada")).toBe(true);
    expect(matches("Matemática", "matematica")).toBe(true);
    expect(matches("educacao", "Educação Física")).toBe(true);
    expect(matches("coracao", "Coração")).toBe(true);
    expect(matches("xyz", "Coração")).toBe(false);
  });

  it("ignora caixa", () => {
    expect(matches("ENGENHARIA", "semana da engenharia")).toBe(true);
  });

  it("escapa metacaracteres: o termo nunca vira regex", () => {
    expect(matches("a.c", "abc")).toBe(false);
    expect(matches("a.c", "a.c")).toBe(true);
    expect(matches("(x+)+", "xxxx")).toBe(false);
    expect(() => new RegExp(buildAccentInsensitivePattern("[[(*"), "i")).not.toThrow();
  });

  it("normaliza espaços consecutivos e extremidades", () => {
    expect(matches("  feira   de  ciencias ", "Feira de Ciências")).toBe(true);
  });

  it("termo vazio ou só espaços gera padrão vazio", () => {
    expect(buildAccentInsensitivePattern("   ")).toBe("");
  });
});

describe("accentInsensitiveRegex", () => {
  it("devolve o operador $regex com opção i", () => {
    const op = accentInsensitiveRegex("Café");
    expect(op).toEqual({ $regex: "[cç][aàáâãäå]f[eèéêë]", $options: "i" });
  });

  it("devolve null para vazio/indefinido (filtro não se aplica)", () => {
    expect(accentInsensitiveRegex("")).toBeNull();
    expect(accentInsensitiveRegex("   ")).toBeNull();
    expect(accentInsensitiveRegex(undefined)).toBeNull();
  });
});
