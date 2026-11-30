import { beforeEach, describe, expect, it, vi } from "vitest";

const { listEvaluations, listReports } = vi.hoisted(() => ({ listEvaluations: vi.fn(), listReports: vi.fn() }));

vi.mock("@domains/projects/models/project.model", () => ({ ProjectModel: {} }));
vi.mock("@domains/disciplines/models/discipline.model", () => ({ DisciplineModel: {} }));
vi.mock("@domains/forms/models/form.model", () => ({ FormModel: {} }));
vi.mock("@domains/evaluations/models/evaluation.model", () => ({ EvaluationModel: {} }));
vi.mock("@domains/reports/models/report.model", () => ({ ReportModel: {} }));
vi.mock("@domains/projects/services/project.service", () => ({ ProjectService: { listProjectsService: vi.fn().mockResolvedValue({ items: [], total: 0 }) } }));
vi.mock("@domains/disciplines/services/discipline.service", () => ({ DisciplineService: { listDisciplinesService: vi.fn().mockResolvedValue({ items: [], total: 0 }) } }));
vi.mock("@domains/forms/services/form.service", () => ({ FormService: { listFormsService: vi.fn().mockResolvedValue({ items: [], total: 0 }) } }));
vi.mock("@domains/evaluations/services/evaluation.service", () => ({ listEventEvaluationsForManagementService: listEvaluations }));
vi.mock("@domains/reports/services/reportStatus.service", () => ({ listEventReportsForOverviewService: listReports }));

import { listUnifiedResourcesService, resolveOverviewKinds } from "./eventResourceOverview.service";

const evaluation = (id: string, projectName: string, evaluatorName: string, updatedAt: string) => ({
    id,
    projectName,
    evaluatorName,
    formTitle: "Banca",
    status: "available",
    updatedAt,
});

describe("resolveOverviewKinds", () => {
    it("avaliações e relatórios só entram com a permissão correspondente", () => {
        expect(resolveOverviewKinds({ evaluations: false, reports: false })).toEqual(["project", "discipline", "form"]);
        expect(resolveOverviewKinds({ evaluations: true, reports: false })).toContain("evaluation");
        expect(resolveOverviewKinds({ evaluations: true, reports: false })).not.toContain("report");
        expect(resolveOverviewKinds({ evaluations: true, reports: true })).toEqual(["project", "discipline", "form", "evaluation", "report"]);
    });
});

describe("listUnifiedResourcesService — avaliações e relatórios", () => {
    beforeEach(() => {
        listEvaluations.mockReset();
        listReports.mockReset();
        listEvaluations.mockResolvedValue({
            items: [
                evaluation("e1", "Zeta", "Carla", "2026-10-01T10:00:00Z"),
                evaluation("e2", "Alfa", "Davi", "2026-10-03T10:00:00Z"),
                evaluation("e3", "Beta", "Carla", "2026-10-02T10:00:00Z"),
            ],
        });
        listReports.mockResolvedValue({ items: [{ id: "r1", title: "Relatório", createdAt: "2026-10-04T10:00:00Z" }], total: 1 });
    });

    const base = { eventId: "ev1", allowedKinds: resolveOverviewKinds({ evaluations: true, reports: true }) } as const;

    it("busca por projeto/avaliador, ordena por recente e pagina em memória", async () => {
        const bySearch = await listUnifiedResourcesService({ ...base, kind: "evaluation", search: "carla" });
        expect(bySearch.items.map((entry) => (entry.item as { id: string }).id)).toEqual(["e3", "e1"]);
        expect(bySearch.total).toBe(2);

        const paged = await listUnifiedResourcesService({ ...base, kind: "evaluation", sort: "recent", page: 2, limit: 2 });
        expect(paged.items.map((entry) => (entry.item as { id: string }).id)).toEqual(["e1"]);
        expect(paged.total).toBe(3);
    });

    it("ordena pelo nome do projeto", async () => {
        const result = await listUnifiedResourcesService({ ...base, kind: "evaluation", sort: "nameAsc" });
        expect(result.items.map((entry) => (entry.item as { projectName: string }).projectName)).toEqual(["Alfa", "Beta", "Zeta"]);
    });

    it("tipo sem permissão vem vazio e nem consulta o domínio", async () => {
        const result = await listUnifiedResourcesService({ eventId: "ev1", allowedKinds: resolveOverviewKinds({ evaluations: false, reports: false }), kind: "evaluation" });
        expect(result).toMatchObject({ items: [], total: 0 });
        expect(listEvaluations).not.toHaveBeenCalled();
    });

    it("relatório usa o vocabulário de ordenação do repositório", async () => {
        await listUnifiedResourcesService({ ...base, kind: "report", sort: "nameDesc", page: 1, limit: 10 });
        expect(listReports).toHaveBeenCalledWith(expect.objectContaining({ eventId: "ev1", sort: "name_desc", page: 1, limit: 10 }));
    });

    it("'all' mistura os tipos permitidos pela mesma chave de ordenação", async () => {
        const result = await listUnifiedResourcesService({ ...base, kind: "all", sort: "recent", page: 1, limit: 10 });
        expect(result.items[0]).toMatchObject({ kind: "report" }); // o mais recente (04/10)
        expect(result.total).toBe(4);
    });
});
