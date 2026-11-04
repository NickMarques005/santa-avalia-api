import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ listEvents: vi.fn(), listProjects: vi.fn() }));
vi.mock("./publicEvent.service", () => ({ listPublicEventsService: mocks.listEvents }));
vi.mock("./publicProject.service", () => ({ listPublicProjectsService: mocks.listProjects }));

import { searchPublicService } from "./publicSearch.service";

const viewer = { authenticated: false };

describe("searchPublicService", () => {
  beforeEach(() => vi.clearAllMocks());

  it("com menos de 2 caracteres devolve grupos vazios sem consultar", async () => {
    await expect(searchPublicService({ q: "a", limit: 5 }, viewer)).resolves.toEqual({ events: [], projects: [] });
    expect(mocks.listEvents).not.toHaveBeenCalled();
    expect(mocks.listProjects).not.toHaveBeenCalled();
  });

  it("junta eventos e projetos repassando busca, limite e visitante", async () => {
    mocks.listEvents.mockResolvedValue({ items: [{ slug: "e" }] });
    mocks.listProjects.mockResolvedValue({ items: [{ slug: "p" }] });

    const result = await searchPublicService({ q: "feira", limit: 3 }, viewer);

    expect(result).toEqual({ events: [{ slug: "e" }], projects: [{ slug: "p" }] });
    expect(mocks.listEvents).toHaveBeenCalledWith(expect.objectContaining({ search: "feira", limit: 3 }), viewer);
    expect(mocks.listProjects).toHaveBeenCalledWith(expect.objectContaining({ search: "feira", limit: 3 }), viewer);
  });
});
