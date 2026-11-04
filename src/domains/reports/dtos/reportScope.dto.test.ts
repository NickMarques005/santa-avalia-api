import { describe, expect, it } from "vitest";
import { GenerateReportDto } from "./generateReport.dto";
import { CreateReportScheduleDto } from "./reportSchedule.dto";
import { resolveReportBlocks } from "../services/reportBlockCatalog.service";

const EVENT = "64b000000000000000000001";
const PROJECT = "64b000000000000000000002";
const DISCIPLINE = "64b000000000000000000003";

const generate = (over: Record<string, unknown>) =>
    GenerateReportDto.safeParse({ type: "event", format: "pdf", persist: true, filters: { eventId: EVENT }, ...over });

const messages = (result: ReturnType<typeof generate>) => (result.success ? [] : result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`));

describe("escopo do relatório (D7.6) — recusa o que não sabe honrar", () => {
    it("dateRange é recusado em qualquer tipo", () => {
        const result = generate({ filters: { eventId: EVENT, dateRange: { start: "2026-01-01", end: "2026-02-01" } } });
        expect(result.success).toBe(false);
        expect(messages(result).join("\n")).toMatch(/filters\.dateRange: Filtro por período não é suportado/);
    });

    it("disciplineId e groupBy só em evento/comparativo", () => {
        expect(generate({ type: "event", filters: { eventId: EVENT, disciplineId: DISCIPLINE }, groupBy: "discipline" }).success).toBe(true);
        expect(generate({ type: "comparative", filters: { eventId: EVENT, disciplineId: DISCIPLINE } }).success).toBe(true);

        const project = generate({ type: "project", filters: { projectId: PROJECT, disciplineId: DISCIPLINE }, groupBy: "discipline" });
        expect(project.success).toBe(false);
        expect(messages(project).join("\n")).toMatch(/filters\.disciplineId/);
        expect(messages(project).join("\n")).toMatch(/groupBy/);
    });

    it("a mesma regra vale para o agendamento", () => {
        const base = { frequency: "on_event_complete", eventId: EVENT, reportConfig: { type: "project", format: "pdf", filters: { projectId: PROJECT, dateRange: { start: "a", end: "b" } } } };
        expect(CreateReportScheduleDto.safeParse(base).success).toBe(false);
        const ok = { ...base, reportConfig: { type: "event", format: "pdf", filters: { eventId: EVENT } } };
        expect(CreateReportScheduleDto.safeParse(ok).success).toBe(true);
    });
});

describe("resolveReportBlocks — `blocks` ausente × vazio (D7.3)", () => {
    it("ausente = todas as peças do tipo", () => {
        expect(resolveReportBlocks("event", "pdf", undefined, undefined).blocks).toHaveLength(7);
    });

    it("[] = só o conteúdo mandatório (antes virava 'todas')", () => {
        expect(resolveReportBlocks("event", "pdf", [], undefined).blocks).toEqual([]);
    });

    it("duplicados somem; bloco fora do catálogo continua 400; gráfico some em CSV", () => {
        expect(resolveReportBlocks("event", "pdf", ["project_ranking", "project_ranking"], undefined).blocks).toEqual(["project_ranking"]);
        expect(() => resolveReportBlocks("event", "pdf", ["inexistente"], undefined)).toThrow();
        expect(resolveReportBlocks("event", "csv", ["project_ranking", "score_distribution_chart"], undefined).blocks).toEqual(["project_ranking"]);
    });
});
