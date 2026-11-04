import { describe, expect, it } from "vitest";
import { bold, stripActivityMarkup } from "./activityMarkup.helper";

describe("bold", () => {
  it("envolve o valor em **", () => {
    expect(bold("Semana da Engenharia 2026")).toBe("**Semana da Engenharia 2026**");
  });

  it("neutraliza ** dentro do valor (não pode abrir/fechar destaque por conta própria)", () => {
    expect(bold("Feira **VIP**")).toBe("**Feira *VIP***");
    expect(stripActivityMarkup(`Evento ${bold("a**b")} criado.`)).toBe("Evento a*b criado.");
  });

  it("valor vazio/nulo não gera ****", () => {
    expect(bold("")).toBe("");
    expect(bold("  ")).toBe("");
    expect(bold(undefined)).toBe("");
  });

  it("mantém aspas do próprio nome intactas", () => {
    expect(bold('Feira "Verde"')).toBe('**Feira "Verde"**');
  });
});

describe("stripActivityMarkup", () => {
  it("remove a marcação e preserva o resto", () => {
    expect(stripActivityMarkup("Fulano estendeu o evento **Semana** até 13/10. Motivo: **x**")).toBe(
      "Fulano estendeu o evento Semana até 13/10. Motivo: x",
    );
  });
});
