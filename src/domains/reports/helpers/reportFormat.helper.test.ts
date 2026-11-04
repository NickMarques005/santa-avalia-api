import { describe, expect, it } from "vitest";
import {
    DEFAULT_PRIMARY_COLOR,
    EMPTY_CELL_TEXT,
    formatReportCell,
    readableTextColor,
    resolvePrimaryColor,
    stripControlChars,
    tintColor,
    toSafeFileName,
    toSheetName,
    toWinAnsi,
} from "./reportFormat.helper";

describe("formatReportCell", () => {
    it("vazio vira traço, nunca 'null'/'undefined'", () => {
        expect(formatReportCell(null)).toBe(EMPTY_CELL_TEXT);
        expect(formatReportCell(undefined)).toBe(EMPTY_CELL_TEXT);
        expect(formatReportCell("")).toBe(EMPTY_CELL_TEXT);
        expect(formatReportCell(Number.NaN, "score")).toBe(EMPTY_CELL_TEXT);
    });

    it("números em pt-BR", () => {
        expect(formatReportCell(8.5, "score")).toBe("8,5");
        expect(formatReportCell(8.333, "score")).toBe("8,33");
        expect(formatReportCell(0, "score")).toBe("0");
        expect(formatReportCell(12.34, "percent")).toBe("12,3%");
        expect(formatReportCell(1234, "integer")).toBe("1.234");
    });

    it("booleano e texto", () => {
        expect(formatReportCell(true)).toBe("Sim");
        expect(formatReportCell(false)).toBe("Não");
        expect(formatReportCell("Ana")).toBe("Ana");
    });

    it("data ISO em horário de Brasília", () => {
        expect(formatReportCell("2026-10-03T15:30:00.000Z", "date")).toBe("03/10/2026 12:30");
        expect(formatReportCell("não é data", "date")).toBe("não é data");
    });
});

describe("toWinAnsi", () => {
    it("acentos do português passam", () => {
        expect(toWinAnsi("Avaliação — ótima, ção ñ “ok”")).toBe("Avaliação — ótima, ção ñ “ok”");
    });

    it("emoji some; símbolos fora da fonte são trocados", () => {
        expect(toWinAnsi("Ótimo 😀👍 trabalho")).toBe("Ótimo  trabalho");
        expect(toWinAnsi("nota ≥ 7 → ok ✓")).toBe("nota >= 7 -> ok v");
        expect(toWinAnsi("日本")).toBe("??");
    });

    it("mantém quebra de linha", () => {
        expect(toWinAnsi("a\nb")).toBe("a\nb");
    });
});

describe("toSheetName", () => {
    it("remove caracteres proibidos, corta em 31 e garante unicidade", () => {
        const taken = new Set<string>();
        expect(toSheetName("Ranking: projetos/2026", taken)).toBe("Ranking projetos 2026");
        const long = "x".repeat(40);
        expect(toSheetName(long, taken)).toHaveLength(31);
        expect(toSheetName(long, taken)).toMatch(/\(2\)$/);
        expect(toSheetName(long, taken).length).toBeLessThanOrEqual(31);
        expect(toSheetName("???", taken)).toBe("Aba");
    });
});

describe("toSafeFileName", () => {
    it("sem acento nem separador", () => {
        expect(toSafeFileName("Relatório de avaliação — Feira/2026")).toBe("Relatorio-de-avaliacao-Feira-2026");
        expect(toSafeFileName("???")).toBe("relatorio");
    });
});

describe("cores do relatório", () => {
    it("resolvePrimaryColor aceita #rgb/#rrggbb e cai no padrão com lixo", () => {
        expect(resolvePrimaryColor("#ABC")).toBe("#aabbcc");
        expect(resolvePrimaryColor("1F3A5F")).toBe("#1f3a5f");
        expect(resolvePrimaryColor("red")).toBe(DEFAULT_PRIMARY_COLOR);
        expect(resolvePrimaryColor("#12345")).toBe(DEFAULT_PRIMARY_COLOR);
        expect(resolvePrimaryColor("javascript:alert(1)")).toBe(DEFAULT_PRIMARY_COLOR);
        expect(resolvePrimaryColor(undefined)).toBe(DEFAULT_PRIMARY_COLOR);
    });

    it("texto legível sobre fundo claro/escuro", () => {
        expect(readableTextColor("#ffff00")).toBe("#000000");
        expect(readableTextColor("#1f3a5f")).toBe("#ffffff");
    });

    it("tintColor clareia em direção ao branco", () => {
        expect(tintColor("#000000", 0.5)).toBe("#808080");
        expect(tintColor("#ffffff", 0.9)).toBe("#ffffff");
    });
});

describe("stripControlChars", () => {
    it("tira controle inválido em XML e mantém tab/quebra de linha", () => {
        expect(stripControlChars("a\u0000b\u0007c\td\ne\u001Ff")).toBe("abc\td\nef");
    });
});

describe("buildReportDownloadName", () => {
    it("título sem acento + extensão do formato", async () => {
        const { buildReportDownloadName } = await import("./reportFormat.helper");
        expect(buildReportDownloadName("Relatório do evento — Feira 2026", "docx")).toBe("Relatorio-do-evento-Feira-2026.docx");
    });
});
