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

describe("catálogo por contexto (evento × apresentação)", () => {
    const PRESENTATION = "64b000000000000000000004";

    it("cada contexto só aceita os próprios tipos", () => {
        expect(generate({ type: "presentation", filters: { eventId: EVENT } }).success).toBe(false);
        expect(generate({ context: "presentation", type: "comparative", filters: { eventId: EVENT } }).success).toBe(false);
        expect(generate({ context: "presentation", type: "presentation", filters: { presentationId: PRESENTATION } }).success).toBe(true);
    });

    it("o geral da apresentação exige presentationId e aceita disciplina/agrupamento", () => {
        const missing = generate({ context: "presentation", type: "presentation", filters: {} });
        expect(messages(missing).join(" | ")).toMatch(/filters.presentationId/);
        expect(generate({ context: "presentation", type: "presentation", filters: { presentationId: PRESENTATION, disciplineId: DISCIPLINE }, groupBy: "discipline" }).success).toBe(true);
    });

    it("blocos validados pelo catálogo do contexto", () => {
        expect(resolveReportBlocks("presentation", "presentation", "pdf", ["form_grades"], undefined).blocks).toEqual(["form_grades"]);
        expect(() => resolveReportBlocks("event", "project", "pdf", ["form_grades"], undefined)).toThrow();
        expect(() => resolveReportBlocks("presentation", "project", "pdf", ["outliers"], undefined)).toThrow();
    });
});

describe("resolveReportBlocks — `blocks` ausente × vazio (D7.3)", () => {
    it("ausente = todas as peças do tipo", () => {
        expect(resolveReportBlocks("event", "event", "pdf", undefined, undefined).blocks).toHaveLength(8);
    });

    it("[] = só o conteúdo mandatório (antes virava 'todas')", () => {
        expect(resolveReportBlocks("event", "event", "pdf", [], undefined).blocks).toEqual([]);
    });

    it("duplicados somem; bloco fora do catálogo continua 400; gráfico some em CSV", () => {
        expect(resolveReportBlocks("event", "event", "pdf", ["project_ranking", "project_ranking"], undefined).blocks).toEqual(["project_ranking"]);
        expect(() => resolveReportBlocks("event", "event", "pdf", ["inexistente"], undefined)).toThrow();
        expect(resolveReportBlocks("event", "event", "csv", ["project_ranking", "score_distribution_chart"], undefined).blocks).toEqual(["project_ranking"]);
    });
});
