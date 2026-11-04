import { describe, expect, it } from "vitest";
import { ReportColumn, ReportContent } from "../documents/reportDocument.types";
import { MAX_TABLE_COLUMNS, allocateColumnWidths, measureColumns, needsLandscape, splitTableColumns } from "./reportColumnLayout.helper";
import { darkenForWhiteText, readableTextColor, resolveReportColor } from "./reportFormat.helper";

const measure = (text: string, bold: boolean): number => text.length * (bold ? 11 : 10) + 20;

describe("allocateColumnWidths", () => {
    it("a soma fecha na largura da página e o mínimo de cada coluna é respeitado", () => {
        const columns: ReportColumn[] = [
            { key: "pos", label: "Posição" },
            { key: "name", label: "Projeto" },
            { key: "score", label: "Nota", kind: "score" },
        ];
        const rows = [{ pos: 1, name: "Dashboard de Análise Financeira Preditiva com Machine Learning", score: 8.5 }];
        const sizing = measureColumns(columns, rows, measure);
        const widths = allocateColumnWidths(sizing, 900);

        expect(widths.reduce((total, width) => total + width, 0)).toBeCloseTo(900);
        widths.forEach((width, index) => expect(width).toBeGreaterThanOrEqual(sizing[index].min - 0.001));
        // texto longo ganha mais espaço que o número
        expect(widths[1]).toBeGreaterThan(widths[2]);
    });

    it("sem espaço para os mínimos, encolhe todos na mesma proporção", () => {
        const widths = allocateColumnWidths([{ min: 100, ideal: 150 }, { min: 300, ideal: 400 }], 200);
        expect(widths).toEqual([50, 150]);
    });

    it("sobra de página vai para as colunas na proporção do ideal", () => {
        const widths = allocateColumnWidths([{ min: 10, ideal: 100 }, { min: 10, ideal: 300 }], 800);
        expect(widths).toEqual([200, 600]);
    });
});

describe("splitTableColumns", () => {
    const cols = (count: number): ReportColumn[] => Array.from({ length: count }, (_, index) => ({ key: `c${index}`, label: `C${index}` }));

    it("até 9 colunas não divide", () => {
        expect(splitTableColumns(cols(9))).toHaveLength(1);
    });

    it("divide em blocos de até 9, repetindo as 2 primeiras colunas e repartindo o resto por igual", () => {
        const blocks = splitTableColumns(cols(12));
        expect(blocks.map((block) => block.map((column) => column.key))).toEqual([
            ["c0", "c1", "c2", "c3", "c4", "c5", "c6"],
            ["c0", "c1", "c7", "c8", "c9", "c10", "c11"],
        ]);
    });

    it("nenhum bloco passa do máximo, mesmo com muitas colunas, e todas as colunas aparecem", () => {
        const blocks = splitTableColumns(cols(30));
        expect(Math.max(...blocks.map((block) => block.length))).toBeLessThanOrEqual(MAX_TABLE_COLUMNS);
        expect(new Set(blocks.flat().map((column) => column.key)).size).toBe(30);
    });
});

describe("needsLandscape", () => {
    const table = (columns: number) => ({
        type: "table" as const,
        columns: Array.from({ length: columns }, (_, index) => ({ key: `c${index}`, label: `C${index}` })),
        rows: [],
    });
    const doc = (columns: number): ReportContent => ({ title: "T", subtitle: null, generatedAt: "2026-10-16T12:00:00Z", sections: [{ id: "s", title: "S", parts: [table(columns)] }] });

    it("8 colunas ou mais pedem paisagem", () => {
        expect(needsLandscape(doc(7))).toBe(false);
        expect(needsLandscape(doc(8))).toBe(true);
    });
});

describe("cor do cabeçalho", () => {
    const luminanceOk = (hex: string) => readableTextColor(hex) === "#ffffff";

    it("verde-limão escurece até o texto branco ler bem; cor escura fica como está", () => {
        expect(darkenForWhiteText("#22e22a")).not.toBe("#22e22a");
        expect(luminanceOk(darkenForWhiteText("#22e22a"))).toBe(true);
        expect(darkenForWhiteText("#1f3a5f")).toBe("#1f3a5f");
        expect(resolveReportColor("lixo")).toBe("#e22828");
    });
});
