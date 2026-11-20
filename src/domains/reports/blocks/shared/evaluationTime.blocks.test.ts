import { describe, expect, it } from "vitest";
import type { ReportBlockDefinition } from "@app-types/features/report/report.types";
import type { ReportPart, ReportSection } from "../../documents/reportDocument.types";
import {
    EvaluationTimeData,
    formatDuration,
    overviewEvaluationTimeBlock,
    projectEvaluationTimeBlock,
    singleEvaluationTimeBlock,
} from "./evaluationTime.blocks";

const definition: ReportBlockDefinition = { id: "evaluation_time", label: "Tempo de avaliação", description: "", chart: false };
const min = (minutes: number, seconds = 0) => (minutes * 60 + seconds) * 1000;
const record = (projectId: string, elapsedMs: number, evaluatorLabel = "Ana") => ({ projectId, projectName: `Projeto ${projectId}`, evaluatorLabel, formTitle: "Banca", elapsedMs });

const keyValues = (section: ReportSection) => {
    const part = section.parts.find((candidate): candidate is Extract<ReportPart, { type: "keyValue" }> => candidate.type === "keyValue");
    return Object.fromEntries((part?.entries ?? []).map((entry) => [entry.label, entry.value]));
};
const table = (section: ReportSection) => section.parts.find((part): part is Extract<ReportPart, { type: "table" }> => part.type === "table");
const noteText = (section: ReportSection) => section.parts.map((part) => (part.type === "note" ? part.text : "")).join(" ");

describe("formatDuration", () => {
    it("formata segundos, minutos e horas", () => {
        expect(formatDuration(45_000)).toBe("45s");
        expect(formatDuration(min(12, 5))).toBe("12min 05s");
        expect(formatDuration(min(65))).toBe("1h 05min");
    });
});

describe("Tempo de avaliação", () => {
    const withLimit = (records: EvaluationTimeData["records"]): EvaluationTimeData => ({ records, limitMinutes: 10 });

    it("uma avaliação: tempo, sugerido e situação (passar do tempo só sinaliza)", () => {
        expect(keyValues(singleEvaluationTimeBlock(definition, withLimit([record("p1", min(12, 30))])))).toEqual({
            "Tempo registrado": "12min 30s",
            "Tempo sugerido": "10 min",
            Situação: "Passou do tempo (+2min 30s)",
        });
        expect(keyValues(singleEvaluationTimeBlock(definition, withLimit([record("p1", min(8))]))).Situação).toBe("Dentro do tempo");
    });

    it("sem registro: sem limite = cronômetro não usado; com limite = sem dados", () => {
        expect(noteText(singleEvaluationTimeBlock(definition, { records: [], limitMinutes: null }))).toMatch(/Não se aplica/);
        expect(noteText(singleEvaluationTimeBlock(definition, { records: [], limitMinutes: 10 }))).toMatch(/Sem dados/);
    });

    it("projeto: uma linha por avaliação + média; coluna de excedente só com limite", () => {
        const section = projectEvaluationTimeBlock(definition, withLimit([record("p1", min(8), "Bia"), record("p1", min(12), "Ana")]));
        expect(table(section)?.rows).toEqual([
            { evaluator: "Ana", form: "Banca", time: "12min 00s", over: "+2min 00s" },
            { evaluator: "Bia", form: "Banca", time: "8min 00s", over: null },
            { evaluator: "Média (2)", time: "10min 00s" },
        ]);
        const noLimit = projectEvaluationTimeBlock(definition, { records: [record("p1", min(8))], limitMinutes: null });
        expect(table(noLimit)?.columns.some((column) => column.key === "over")).toBe(false);
    });

    it("visão geral: por projeto, respeitando o escopo, sem nome de avaliador", () => {
        const section = overviewEvaluationTimeBlock(definition, withLimit([record("p1", min(8)), record("p1", min(12)), record("p2", min(20))]), new Set(["p1"]));
        expect(keyValues(section)).toMatchObject({ "Avaliações cronometradas": 2, "Passaram do tempo sugerido": 1 });
        expect(table(section)?.rows).toEqual([{ project: "Projeto p1", timed: 2, average: "10min 00s", longest: "12min 00s", over: 1 }]);
    });
});
