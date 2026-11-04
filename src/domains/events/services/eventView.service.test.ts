import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `GET /events/:id/view` também serve eventos públicos a quem NÃO é membro, então os recursos sensíveis só podem ser
 * buscados com a mesma régua das rotas que os listam. Provam: (1) visitante não dispara nenhuma busca de
 * formulário/avaliação/relatório e recebe os buckets `restricted`; (2) membro sem permissão vê formulários, não
 * avaliações/relatórios; (3) cada permissão libera só o seu recurso; (4) organizador e admin veem tudo.
 * A listagem paginada (`getEventViewResourcePage`) usa a MESMA régua: disciplinas são públicas, o resto segue acima.
 */

const OID = (n: number) => n.toString(16).padStart(24, "0");
const EV = OID(99);

const state = vi.hoisted(() => ({ user: null as any }));

const builders = vi.hoisted(() => ({
  disciplines: vi.fn(async () => ({ items: [{ id: "d1", name: "Física" }], total: 12 })),
  forms: vi.fn(async () => ({ items: [{ id: "f1", title: "Rubrica" }], total: 1 })),
  evaluations: vi.fn(async () => ({ items: [{ id: "e1", title: "Rubrica" }], total: 1 })),
  reports: vi.fn(async () => ({ items: [{ id: "r1", title: "Final", type: "event", format: "pdf", status: "persisted" }], total: 1 })),
}));

vi.mock("@domains/projects/repositories/project.repository", () => ({
  findProjectsPaged: vi.fn(async () => ({ items: [], total: 0 })),
}));
vi.mock("@domains/events/repositories/savedEvent.repository", () => ({
  isEventSavedByUser: vi.fn(async () => false),
}));
vi.mock("@domains/users/repositories/user.repository", () => ({
  findUserByUid: vi.fn(async () => state.user),
}));
vi.mock("@domains/events/services/eventMainTasks.service", () => ({
  computeEventMainTaskStatuses: vi.fn(async () => ({ progress: 50 })),
}));
vi.mock("@domains/events/helpers/eventViewResources.helper", () => ({
  restrictedBucket: () => ({ items: [], total: 0, restricted: true }),
  toViewProjectItem: (p: { _id: unknown; name: string }) => ({ id: String(p._id), name: p.name }),
  buildDisciplinesBucket: builders.disciplines,
  buildFormsBucket: builders.forms,
  buildEvaluationsBucket: builders.evaluations,
  buildReportsBucket: builders.reports,
}));

import { getEventView, getEventViewResourcePage } from "./eventView.service";

const makeEvent = (members: any[], roles: Record<string, Record<string, boolean>> = {}) =>
  ({
    id: EV,
    name: "Feira de Ciências",
    slug: "feira",
    memberIds: members.map((m) => m.uid),
    members,
    projectIds: [],
    settings: { roles },
    createdAt: new Date("2026-01-01T00:00:00Z"),
  }) as any;

describe("getEventView — recursos compactos e acesso", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.user = { _id: OID(1), role: "usuario" };
  });

  it("visitante (não membro): nada é buscado e os três buckets saem restritos", async () => {
    const view = await getEventView(makeEvent([{ uid: "org", isOrganizer: true }]), "visitor");

    for (const key of ["forms", "evaluations", "reports"] as const) {
      expect(view.resources[key]).toEqual({ items: [], total: 0, restricted: true });
    }
    expect(builders.forms).not.toHaveBeenCalled();
    expect(builders.evaluations).not.toHaveBeenCalled();
    expect(builders.reports).not.toHaveBeenCalled();
  });

  it("membro sem permissões: vê formulários; avaliações e relatórios ficam restritos", async () => {
    const event = makeEvent([{ uid: "m", role: "avaliador" }], { avaliador: { canManageEvaluations: false, canGenerateReports: false } });
    const view = await getEventView(event, "m");

    expect(view.resources.forms.restricted).toBeUndefined();
    expect(view.resources.forms.total).toBe(1);
    expect(view.resources.evaluations.restricted).toBe(true);
    expect(view.resources.reports.restricted).toBe(true);
    expect(builders.evaluations).not.toHaveBeenCalled();
    expect(builders.reports).not.toHaveBeenCalled();
  });

  it("canManageEvaluations libera só avaliações; canGenerateReports libera só relatórios", async () => {
    const roles = {
      gestor: { canManageEvaluations: true },
      analista: { canGenerateReports: true },
    };
    const event = makeEvent(
      [
        { uid: "g", role: "gestor" },
        { uid: "a", role: "analista" },
      ],
      roles,
    );

    const gestor = await getEventView(event, "g");
    expect(gestor.resources.evaluations.restricted).toBeUndefined();
    expect(gestor.resources.reports.restricted).toBe(true);

    const analista = await getEventView(event, "a");
    expect(analista.resources.evaluations.restricted).toBe(true);
    expect(analista.resources.reports.restricted).toBeUndefined();
  });

  it("organizador vê os três recursos", async () => {
    const view = await getEventView(makeEvent([{ uid: "org", isOrganizer: true }]), "org");

    expect(view.resources.forms.total).toBe(1);
    expect(view.resources.evaluations.total).toBe(1);
    expect(view.resources.reports.total).toBe(1);
    expect(builders.forms).toHaveBeenCalledWith(EV);
    expect(builders.evaluations).toHaveBeenCalledWith(EV);
    expect(builders.reports).toHaveBeenCalledWith(EV);
  });

  it("admin que não é membro também vê os três recursos", async () => {
    state.user = { _id: OID(2), role: "administrador" };
    const view = await getEventView(makeEvent([{ uid: "org", isOrganizer: true }]), "admin");

    expect(view.resources.forms.restricted).toBeUndefined();
    expect(view.resources.evaluations.restricted).toBeUndefined();
    expect(view.resources.reports.restricted).toBeUndefined();
  });
});

describe("getEventViewResourcePage — listagem completa paginada com a mesma régua de acesso", () => {
  const paging = { page: 2, limit: 5 };
  const organizer = () => makeEvent([{ uid: "org", isOrganizer: true }]);

  beforeEach(() => {
    vi.clearAllMocks();
    state.user = { _id: OID(1), role: "usuario" };
  });

  it("disciplinas são públicas: visitante pagina e recebe os metadados da página", async () => {
    const page = await getEventViewResourcePage(organizer(), "visitor", "disciplines", paging);

    expect(builders.disciplines).toHaveBeenCalledWith(EV, paging);
    expect(page).toEqual({
      items: [{ id: "d1", name: "Física" }],
      total: 12,
      page: 2,
      limit: 5,
      totalPages: 3,
    });
    expect(page.restricted).toBeUndefined();
  });

  it("visitante: formulários, avaliações e relatórios saem vazios e restritos, sem nenhuma busca", async () => {
    for (const type of ["forms", "evaluations", "reports"] as const) {
      const page = await getEventViewResourcePage(organizer(), "visitor", type, paging);

      expect(page).toEqual({ items: [], total: 0, restricted: true, page: 2, limit: 5, totalPages: 0 });
    }
    expect(builders.forms).not.toHaveBeenCalled();
    expect(builders.evaluations).not.toHaveBeenCalled();
    expect(builders.reports).not.toHaveBeenCalled();
  });

  it("membro vê formulários paginados; avaliações e relatórios dependem da permissão", async () => {
    const event = makeEvent([{ uid: "m", role: "avaliador" }], { avaliador: { canManageEvaluations: false, canGenerateReports: false } });

    const forms = await getEventViewResourcePage(event, "m", "forms", paging);
    expect(builders.forms).toHaveBeenCalledWith(EV, paging);
    expect(forms.restricted).toBeUndefined();
    expect(forms.items).toHaveLength(1);

    expect((await getEventViewResourcePage(event, "m", "evaluations", paging)).restricted).toBe(true);
    expect((await getEventViewResourcePage(event, "m", "reports", paging)).restricted).toBe(true);
    expect(builders.evaluations).not.toHaveBeenCalled();
    expect(builders.reports).not.toHaveBeenCalled();
  });

  it("canManageEvaluations libera só avaliações; canGenerateReports libera só relatórios", async () => {
    const event = makeEvent(
      [
        { uid: "g", role: "gestor" },
        { uid: "a", role: "analista" },
      ],
      { gestor: { canManageEvaluations: true }, analista: { canGenerateReports: true } },
    );

    expect((await getEventViewResourcePage(event, "g", "evaluations", paging)).restricted).toBeUndefined();
    expect((await getEventViewResourcePage(event, "g", "reports", paging)).restricted).toBe(true);
    expect((await getEventViewResourcePage(event, "a", "reports", paging)).restricted).toBeUndefined();
    expect((await getEventViewResourcePage(event, "a", "evaluations", paging)).restricted).toBe(true);
  });

  it("admin que não é membro lista tudo", async () => {
    state.user = { _id: OID(2), role: "administrador" };

    for (const type of ["disciplines", "forms", "evaluations", "reports"] as const) {
      expect((await getEventViewResourcePage(organizer(), "admin", type, paging)).restricted).toBeUndefined();
    }
  });

  it("sem itens: totalPages é 0", async () => {
    builders.disciplines.mockResolvedValueOnce({ items: [], total: 0 });

    const page = await getEventViewResourcePage(organizer(), "visitor", "disciplines", paging);

    expect(page.totalPages).toBe(0);
  });
});
