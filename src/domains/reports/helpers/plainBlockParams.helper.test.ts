import { describe, expect, it } from "vitest";
import { plainBlockParams } from "./plainBlockParams.helper";

describe("plainBlockParams", () => {
    it("Map do Mongoose (agendamento hidratado) vira objeto puro", () => {
        expect(plainBlockParams(new Map([["top_n_highlight", 8]]))).toEqual({ top_n_highlight: 8 });
    });

    it("objeto puro (lean/testes) passa; valores não numéricos são descartados", () => {
        expect(plainBlockParams({ top_n_highlight: 3, lixo: "x" })).toEqual({ top_n_highlight: 3 });
    });

    it("ausente continua ausente", () => {
        expect(plainBlockParams(undefined)).toBeUndefined();
        expect(plainBlockParams(null)).toBeUndefined();
    });
});
