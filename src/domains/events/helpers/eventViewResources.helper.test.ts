import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Montagem dos buckets de disciplina/formulário/avaliação/relatório do resumo de recursos do `/view` (e da listagem
 * paginada `/view/resources/:type`, que reaproveita os mesmos builders com `page`/`limit`), com Mongo SUBSTITUÍDO.
 * Provam: o mapeamento pro formato compacto, a resolução em lote de nome/avatar (projeto) e título (formulário) das
 * avaliações, e que a prévia usa o `total` do repositório (não o tamanho da lista).
 */

const OID = (n: number) => n.toString(16).padStart(24, "0");
const EV = OID(99);
const P1 = OID(10);
const P2 = OID(11);
const F1 = OID(20);

const mocks = vi.hoisted(() => ({
  findForms: vi.fn(),
  countForms: vi.fn(),
  findDisciplines: vi.fn(),
  countDisciplines: vi.fn(),
  findEventEvaluationsForSummary: vi.fn(),
  findReportsPaged: vi.fn(),
  projectFind: vi.fn(),
  formFind: vi.fn(),
  // Model.find(...).select(...).lean().exec() → resolve o que o mock do teste devolver
  chain:
    (fn: (...args: any[]) => any) =>
    (...args: any[]) => ({
      select: () => ({ lean: () => ({ exec: async () => fn(...args) }) }),
    }),
}));

vi.mock("@domains/forms/repositories/form.repository", () => ({
  findForms: mocks.findForms,
  countForms: mocks.countForms,
}));
vi.mock("@domains/disciplines/repositories/discipline.repository", () => ({
  findDisciplines: mocks.findDisciplines,
  countDisciplines: mocks.countDisciplines,
}));
vi.mock("@domains/evaluations/repositories/evaluations.repository", () => ({
  EvaluationsRepository: { findEventEvaluationsForSummary: mocks.findEventEvaluationsForSummary },
}));
vi.mock("@domains/reports/repositories/report.repository", () => ({
  findReportsPaged: mocks.findReportsPaged,
}));
vi.mock("@domains/projects/models/project.model", () => ({
  ProjectModel: { find: mocks.chain(mocks.projectFind) },
}));
vi.mock("@domains/forms/models/form.model", () => ({
  FormModel: { find: mocks.chain(mocks.formFind) },
}));

import {
  VIEW_RESOURCE_MAX_PAGE_SIZE,
  VIEW_RESOURCE_PREVIEW_LIMIT,
  buildDisciplinesBucket,
  buildEvaluationsBucket,
  buildFormsBucket,
  buildReportsBucket,
  restrictedBucket,
} from "./eventViewResources.helper";

describe("eventViewResources.helper", () => {
  beforeEach(() => vi.clearAllMocks());

  it("restrictedBucket: vazio e sinalizado", () => {
    expect(restrictedBucket()).toEqual({ items: [], total: 0, restricted: true });
  });

  it("formulários: formato compacto, snapshot derivado e total do repositório", async () => {
    mocks.findForms.mockResolvedValue([
      { _id: F1, title: "Rubrica", description: "Critérios", formSnapshot: { url: "https://img/snap.png" } },
      { _id: OID(21), title: "Inscrição" },
    ]);
    mocks.countForms.mockResolvedValue(14);

    const bucket = await buildFormsBucket(EV);

    expect(mocks.findForms).toHaveBeenCalledWith({ eventId: EV, skip: 0, limit: VIEW_RESOURCE_PREVIEW_LIMIT });
    expect(bucket.total).toBe(14);
    expect(bucket.items).toEqual([
      { id: F1, title: "Rubrica", description: "Critérios", formSnapshotUrl: "https://img/snap.png" },
      { id: OID(21), title: "Inscrição", description: null, formSnapshotUrl: null },
    ]);
  });

  it("avaliações: título do formulário, nome/avatar do projeto, e fallback quando o vínculo sumiu", async () => {
    mocks.findEventEvaluationsForSummary.mockResolvedValue({
      total: 37,
      items: [
        { _id: OID(1), projectId: P1, formId: F1, status: "completed", finalGrade: 8.5 },
        { _id: OID(2), projectId: P2, formId: OID(77), status: "scheduled", finalGrade: null },
      ],
    });
    mocks.projectFind.mockReturnValue([{ _id: P1, name: "Horta Vertical", image: { url: "https://img/horta.png" } }]);
    mocks.formFind.mockReturnValue([{ _id: F1, title: "Avaliação técnica" }]);

    const bucket = await buildEvaluationsBucket(EV);

    expect(bucket.total).toBe(37);
    expect(bucket.items).toEqual([
      {
        id: OID(1),
        title: "Avaliação técnica",
        projectName: "Horta Vertical",
        projectAvatarUrl: "https://img/horta.png",
        finalGrade: 8.5,
        status: "completed",
      },
      // projeto e formulário já removidos: nada quebra, cai no rótulo genérico
      { id: OID(2), title: "Avaliação", projectName: null, projectAvatarUrl: null, finalGrade: null, status: "scheduled" },
    ]);
  });

  it("avaliações: sem nenhuma, não consulta projetos nem formulários", async () => {
    mocks.findEventEvaluationsForSummary.mockResolvedValue({ items: [], total: 0 });

    const bucket = await buildEvaluationsBucket(EV);

    expect(bucket).toEqual({ items: [], total: 0 });
    expect(mocks.projectFind).not.toHaveBeenCalled();
    expect(mocks.formFind).not.toHaveBeenCalled();
  });

  it("relatórios: só persistidos, mais recentes primeiro, sem expor storageKey", async () => {
    mocks.findReportsPaged.mockResolvedValue({
      total: 3,
      items: [
        {
          _id: OID(5),
          title: "Resultado final",
          type: "event",
          format: "pdf",
          status: "persisted",
          fileSizeKb: 320,
          createdAt: new Date("2026-10-01T12:00:00Z"),
          eventName: "Feira",
          autoGenerated: true,
          storageKey: "reports/secret-key.pdf",
        },
      ],
    });

    const bucket = await buildReportsBucket(EV);

    expect(mocks.findReportsPaged).toHaveBeenCalledWith({
      eventId: EV,
      persistedOnly: true,
      sort: "date_desc",
      page: 1,
      limit: VIEW_RESOURCE_PREVIEW_LIMIT,
    });
    expect(bucket.total).toBe(3);
    expect(bucket.items).toEqual([
      {
        id: OID(5),
        title: "Resultado final",
        type: "event",
        format: "pdf",
        status: "persisted",
        fileSizeKb: 320,
        createdAt: "2026-10-01T12:00:00.000Z",
        eventName: "Feira",
        autoGenerated: true,
      },
    ]);
    expect(JSON.stringify(bucket)).not.toContain("secret-key");
  });

  it("disciplinas: formato compacto, avatar da imagem e total do repositório", async () => {
    mocks.findDisciplines.mockResolvedValue([
      { _id: OID(30), name: "Física", description: "Mecânica", image: { url: "https://img/fis.png" } },
      { _id: OID(31), name: "Química" },
    ]);
    mocks.countDisciplines.mockResolvedValue(8);

    const bucket = await buildDisciplinesBucket(EV);

    expect(mocks.findDisciplines).toHaveBeenCalledWith({ eventId: EV, skip: 0, limit: VIEW_RESOURCE_PREVIEW_LIMIT });
    expect(bucket.total).toBe(8);
    expect(bucket.items).toEqual([
      { id: OID(30), name: "Física", avatarUrl: "https://img/fis.png", description: "Mecânica" },
      { id: OID(31), name: "Química", avatarUrl: null, description: null },
    ]);
  });

  describe("paginação (listagem completa do /view/resources/:type)", () => {
    it("formulários e disciplinas: página N vira skip=(N-1)*limit", async () => {
      mocks.findForms.mockResolvedValue([]);
      mocks.countForms.mockResolvedValue(0);
      mocks.findDisciplines.mockResolvedValue([]);
      mocks.countDisciplines.mockResolvedValue(0);

      await buildFormsBucket(EV, { page: 3, limit: 5 });
      await buildDisciplinesBucket(EV, { page: 2, limit: 20 });

      expect(mocks.findForms).toHaveBeenCalledWith({ eventId: EV, skip: 10, limit: 5 });
      expect(mocks.findDisciplines).toHaveBeenCalledWith({ eventId: EV, skip: 20, limit: 20 });
    });

    it("avaliações: repassa limit e skip ao repositório", async () => {
      mocks.findEventEvaluationsForSummary.mockResolvedValue({ items: [], total: 0 });

      await buildEvaluationsBucket(EV, { page: 4, limit: 5 });

      expect(mocks.findEventEvaluationsForSummary).toHaveBeenCalledWith(EV, 5, 15);
    });

    it("relatórios: repassa page e limit (o repositório calcula o skip)", async () => {
      mocks.findReportsPaged.mockResolvedValue({ items: [], total: 0 });

      await buildReportsBucket(EV, { page: 2, limit: 5 });

      expect(mocks.findReportsPaged).toHaveBeenCalledWith({
        eventId: EV,
        persistedOnly: true,
        sort: "date_desc",
        page: 2,
        limit: 5,
      });
    });

    it("limita o tamanho da página e ignora page/limit inválidos", async () => {
      mocks.findForms.mockResolvedValue([]);
      mocks.countForms.mockResolvedValue(0);

      await buildFormsBucket(EV, { page: 0, limit: 9999 });
      expect(mocks.findForms).toHaveBeenLastCalledWith({ eventId: EV, skip: 0, limit: VIEW_RESOURCE_MAX_PAGE_SIZE });

      await buildFormsBucket(EV, { page: -3, limit: 0 });
      expect(mocks.findForms).toHaveBeenLastCalledWith({ eventId: EV, skip: 0, limit: 1 });
    });
  });
});
