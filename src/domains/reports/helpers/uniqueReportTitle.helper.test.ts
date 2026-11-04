import { describe, expect, it } from "vitest";
import { resolveUniqueReportTitle } from "./uniqueReportTitle.helper";

describe("resolveUniqueReportTitle", () => {
    it("mantém o título quando livre", () => {
        expect(resolveUniqueReportTitle("A", ["B"])).toBe("A");
    });
    it("adiciona (2) na primeira repetição", () => {
        expect(resolveUniqueReportTitle("A", ["A"])).toBe("A (2)");
    });
    it("continua a numeração", () => {
        expect(resolveUniqueReportTitle("A", ["A", "A (2)", "A (3)"])).toBe("A (4)");
    });
    it("título digitado já com sufixo vai para o próximo número da raiz", () => {
        expect(resolveUniqueReportTitle("A (2)", ["A", "A (2)"])).toBe("A (3)");
    });
    it("não confunde prefixos parecidos", () => {
        expect(resolveUniqueReportTitle("A", ["A", "A (2) extra", "AB (5)"])).toBe("A (2)");
    });
});
