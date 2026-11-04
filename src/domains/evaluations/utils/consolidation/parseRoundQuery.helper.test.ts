import { describe, expect, it } from "vitest";
import { parseRoundQuery } from "./parseRoundQuery.helper";

describe("parseRoundQuery", () => {
  it("ausente ou vazio ⇒ round efetivo (undefined)", () => {
    expect(parseRoundQuery(undefined)).toEqual({ ok: true, round: undefined });
    expect(parseRoundQuery("")).toEqual({ ok: true, round: undefined });
  });

  it("inteiro positivo ⇒ o número", () => {
    expect(parseRoundQuery("1")).toEqual({ ok: true, round: 1 });
    expect(parseRoundQuery(" 12 ")).toEqual({ ok: true, round: 12 });
  });

  it.each(["0", "-1", "1.5", "abc", "1e2", "0x10", "9999999999999999999999"])("%s ⇒ inválido", (value) => {
    expect(parseRoundQuery(value)).toEqual({ ok: false });
  });

  it("lista/objeto (?round=1&round=2) ⇒ inválido", () => {
    expect(parseRoundQuery(["1", "2"])).toEqual({ ok: false });
    expect(parseRoundQuery({ a: 1 })).toEqual({ ok: false });
  });
});
