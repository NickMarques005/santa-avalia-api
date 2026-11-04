import { describe, expect, it } from "vitest";
import { isSameGrade, resolveRevision } from "./revision.helper";

const NOW = new Date("2026-10-03T12:00:00.000Z");
const COMPUTED = new Date("2026-10-03T11:00:00.000Z");

describe("isSameGrade", () => {
    it("null só é igual a null (sem nota ≠ 0)", () => {
        expect(isSameGrade(null, null)).toBe(true);
        expect(isSameGrade(undefined, null)).toBe(true);
        expect(isSameGrade(null, 0)).toBe(false);
        expect(isSameGrade(0, null)).toBe(false);
    });

    it("ignora ruído de ponto flutuante, mas não uma mudança real", () => {
        expect(isSameGrade(70, 70 + 1e-9)).toBe(true);
        expect(isSameGrade(70, 70.01)).toBe(false);
    });
});

describe("resolveRevision", () => {
    const previous = { finalPercentage: 70, computedAt: COMPUTED, revision: 0 };

    it("evento não congelado ⇒ nunca revisa (em andamento a nota muda o tempo todo)", () => {
        expect(resolveRevision({ frozen: false, previous, nextPercentage: 50, now: NOW })).toBeNull();
    });

    it("congelado e nota mudou ⇒ registra a revisão (valor absoluto, 1ª vez = 1)", () => {
        expect(resolveRevision({ frozen: true, previous, nextPercentage: 50, now: NOW })).toEqual({ revisedAt: NOW, revision: 1 });
    });

    it("segunda mudança soma sobre a anterior", () => {
        expect(resolveRevision({ frozen: true, previous: { ...previous, revision: 2 }, nextPercentage: 90, now: NOW })).toEqual({ revisedAt: NOW, revision: 3 });
    });

    it("congelado mas a nota não mudou (recálculo à toa) ⇒ não revisa", () => {
        expect(resolveRevision({ frozen: true, previous, nextPercentage: 70, now: NOW })).toBeNull();
    });

    it("restaurar que devolve a nota original conta como nova revisão (houve mudança ao descartar e outra ao restaurar)", () => {
        const afterDiscard = { finalPercentage: 50, computedAt: COMPUTED, revision: 1 };
        expect(resolveRevision({ frozen: true, previous: afterDiscard, nextPercentage: 70, now: NOW })).toEqual({ revisedAt: NOW, revision: 2 });
    });

    it("sem nota ⇄ com nota é mudança (descartar a última avaliação tira o projeto do ranking)", () => {
        expect(resolveRevision({ frozen: true, previous, nextPercentage: null, now: NOW })?.revision).toBe(1);
        expect(resolveRevision({ frozen: true, previous: { ...previous, finalPercentage: null }, nextPercentage: 80, now: NOW })?.revision).toBe(1);
    });

    it("sem base de comparação real (nunca existiu / placeholder de 'defasado') ⇒ não revisa", () => {
        expect(resolveRevision({ frozen: true, previous: null, nextPercentage: 80, now: NOW })).toBeNull();
        expect(resolveRevision({ frozen: true, previous: { finalPercentage: null, computedAt: null }, nextPercentage: 80, now: NOW })).toBeNull();
    });
});
