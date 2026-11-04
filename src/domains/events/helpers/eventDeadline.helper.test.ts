import { describe, expect, it } from "vitest";
import { isDeadlinePassed, isValidDeadline, parseDeadlineInstant } from "./eventDeadline.helper";

// Fuso do evento: America/Sao_Paulo (UTC-3).
const brt = (iso: string) => new Date(`${iso}-03:00`);

describe("parseDeadlineInstant", () => {
  it("só data vale até o FIM do dia no fuso do evento", () => {
    expect(parseDeadlineInstant("2026-10-20")?.toISOString()).toBe(brt("2026-10-20T23:59:59.999").toISOString());
  });

  it("data e hora vale naquele instante", () => {
    expect(parseDeadlineInstant("2026-10-20T10:00:00-03:00")?.toISOString()).toBe(brt("2026-10-20T10:00:00").toISOString());
  });

  it.each([undefined, null, "", "amanhã", "2026-13-45", "20/10/2026"])("ausente ou inválido (%s) = null", (value) => {
    expect(parseDeadlineInstant(value as string | null | undefined)).toBeNull();
  });
});

describe("isDeadlinePassed", () => {
  it("no próprio dia do prazo ainda vale, até 23:59 de Brasília (não vence à meia-noite UTC)", () => {
    expect(isDeadlinePassed("2026-10-20", brt("2026-10-20T00:00:00"))).toBe(false);
    expect(isDeadlinePassed("2026-10-20", brt("2026-10-20T22:30:00"))).toBe(false);
    expect(isDeadlinePassed("2026-10-20", brt("2026-10-21T00:00:01"))).toBe(true);
  });

  it("sem prazo (ou inválido) nunca vence", () => {
    expect(isDeadlinePassed(null)).toBe(false);
    expect(isDeadlinePassed("lixo", brt("2099-01-01T00:00:00"))).toBe(false);
  });
});

describe("isValidDeadline", () => {
  it("aceita data e data-hora; recusa texto qualquer", () => {
    expect(isValidDeadline("2026-10-20")).toBe(true);
    expect(isValidDeadline("2026-10-20T10:00:00Z")).toBe(true);
    expect(isValidDeadline("quando der")).toBe(false);
  });
});
