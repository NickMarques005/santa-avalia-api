import { describe, expect, it } from "vitest";
import { LiveDisciplineItem } from "../dtos/eventLiveEvaluations.dto";
import { LIVE_PROJECTS_MAX_PAGE_SIZE, LiveProjectItem, LiveProjectsQueryDto } from "../dtos/eventLiveProjects.dto";
import { LiveRawFormAssignment } from "./eventLiveEvaluations.helper";
import {
  LiveProjectRecord,
  LiveProjectsInput,
  buildLiveProjectFacets,
  buildLiveProjectItems,
  filterLiveProjects,
  normalizeLiveSearchText,
  paginateLiveProjects,
  resolveLiveFilterTargets,
  resolveLiveProjectState,
  sortLiveProjects,
  summarizeLiveProjects,
} from "./eventLiveProjects.helper";

const discipline = (id: string, name: string): LiveDisciplineItem => ({ id, name });
const DISCIPLINES = new Map([
  ["d-bio", discipline("d-bio", "Biologia")],
  ["d-fis", discipline("d-fis", "Física")],
  ["d-art", discipline("d-art", "Artes")],
]);

const project = (id: string, name: string, extra: Partial<LiveProjectRecord> = {}): LiveProjectRecord => ({
  id,
  name,
  description: null,
  imageUrl: null,
  groupMembers: [{ id: `${id}-m1`, name: `Aluno de ${name}`, avatar: null, isLeader: true }],
  disciplineIds: [],
  ...extra,
});

const evaluator = (userId: string) => ({ userId, name: `Avaliador ${userId}`, avatarUrl: null, role: "evaluator" });

const assignment = (id: string, projectId: string, evaluators: string[]): LiveRawFormAssignment => ({
  id,
  formId: `form-${id}`,
  projectId,
  eventId: "ev1",
  gradedEvaluators: evaluators.map(evaluator),
  accessMode: "restricted",
  restrictedToSessionPeriod: true,
});

const evaluation = (formAssignmentId: string, evaluatorId: string, status: string) => ({
  formAssignmentId,
  evaluatorId,
  status: status as never,
});

/**
 * P1 "Robô": A1 (u1,u2) + A2 (u1), ambos na sessão S1.   P2 "Água": A3 (u2) na S2.   P3 "Sem vínculo": nenhum.
 * Avaliações: A1:u1 concluída · A1:u2 em andamento · A2:u1 concluída · A3:u2 agendada.
 */
const baseInput = (over: Partial<LiveProjectsInput> = {}): LiveProjectsInput => ({
  projects: [project("P1", "Robô"), project("P2", "Água"), project("P3", "Sem vínculo")],
  disciplines: DISCIPLINES,
  formAssignments: [assignment("A1", "P1", ["u1", "u2"]), assignment("A2", "P1", ["u1"]), assignment("A3", "P2", ["u2"])],
  sessionAssignments: [
    { formAssignmentId: "A1", eventSessionId: "S1" },
    { formAssignmentId: "A2", eventSessionId: "S1" },
    { formAssignmentId: "A3", eventSessionId: "S2" },
  ],
  evaluations: [
    evaluation("A1", "u1", "completed"),
    evaluation("A1", "u2", "in_progress"),
    evaluation("A2", "u1", "completed"),
    evaluation("A3", "u2", "scheduled"),
  ],
  currentEvaluatorId: "u1",
  scoped: false,
  ...over,
});

const byId = (items: LiveProjectItem[], id: string) => items.find((item) => item.id === id)!;

describe("resolveLiveProjectState", () => {
  it.each([
    [{ totalEvaluations: 0, completedEvaluations: 0, hasOngoing: false }, "unassigned"],
    [{ totalEvaluations: 0, completedEvaluations: 0, hasOngoing: true }, "unassigned"],
    [{ totalEvaluations: 3, completedEvaluations: 3, hasOngoing: false }, "completed"],
    [{ totalEvaluations: 3, completedEvaluations: 1, hasOngoing: false }, "in_progress"],
    [{ totalEvaluations: 3, completedEvaluations: 0, hasOngoing: true }, "in_progress"],
    [{ totalEvaluations: 3, completedEvaluations: 0, hasOngoing: false }, "pending"],
  ] as const)("%j → %s", (input, expected) => {
    expect(resolveLiveProjectState(input)).toBe(expected);
  });
});

describe("buildLiveProjectItems — quem gerencia", () => {
  const items = buildLiveProjectItems(baseInput());

  it("conta cada avaliador de cada vínculo como 1 avaliação", () => {
    const robo = byId(items, "P1");
    expect(robo.totalEvaluations).toBe(3);
    // A1:u1 concluída + A2:u1 concluída
    expect(robo.completedEvaluations).toBe(2);
    expect(robo.evaluationState).toBe("in_progress");
  });

  it("deduz o estado por projeto e marca sem avaliador como unassigned", () => {
    expect(byId(items, "P2")).toMatchObject({ totalEvaluations: 1, completedEvaluations: 0, evaluationState: "pending" });
    expect(byId(items, "P3")).toMatchObject({ totalEvaluations: 0, evaluationState: "unassigned", sessionIds: [] });
  });

  it("isAssignedToMe olha os avaliadores do vínculo", () => {
    expect(byId(items, "P1").isAssignedToMe).toBe(true);
    expect(byId(items, "P2").isAssignedToMe).toBe(false);
    expect(byId(items, "P3").isAssignedToMe).toBe(false);
  });

  it("sessionIds sem repetição, na ordem em que aparecem", () => {
    expect(byId(items, "P1").sessionIds).toEqual(["S1"]);
    expect(byId(items, "P2").sessionIds).toEqual(["S2"]);
  });

  it("um vínculo em duas sessões lista as duas, sem duplicar", () => {
    const result = buildLiveProjectItems(
      baseInput({
        sessionAssignments: [
          { formAssignmentId: "A1", eventSessionId: "S1" },
          { formAssignmentId: "A1", eventSessionId: "S2" },
          { formAssignmentId: "A2", eventSessionId: "S1" },
        ],
      }),
    );
    expect(byId(result, "P1").sessionIds).toEqual(["S1", "S2"]);
  });

  it("projeto concluído quando todas as avaliações estão concluídas", () => {
    const result = buildLiveProjectItems(
      baseInput({
        evaluations: [evaluation("A3", "u2", "completed")],
        formAssignments: [assignment("A3", "P2", ["u2"])],
      }),
    );
    expect(byId(result, "P2").evaluationState).toBe("completed");
  });

  it("antes de o evento começar (sem avaliações) o total vem da configuração e o estado é pending", () => {
    const result = buildLiveProjectItems(baseInput({ evaluations: [] }));
    expect(byId(result, "P1")).toMatchObject({ totalEvaluations: 3, completedEvaluations: 0, evaluationState: "pending" });
  });

  it("devolve só nome/avatar/liderança dos integrantes, nunca e-mail ou RA", () => {
    const withSecrets = project("P9", "Segredo", {
      groupMembers: [{ id: "m1", name: "Ana", avatar: "https://a/1.png", isLeader: true, email: "ana@x.com", ra: "123" } as never],
    });
    const [item] = buildLiveProjectItems(baseInput({ projects: [withSecrets] }));
    expect(item.groupMembers).toEqual([{ id: "m1", name: "Ana", avatar: "https://a/1.png", isLeader: true }]);
    expect(JSON.stringify(item)).not.toContain("ana@x.com");
  });

  it("resolve disciplinas pelo mapa (ignora ids desconhecidos) e usa a imagem como avatar", () => {
    const [item] = buildLiveProjectItems(
      baseInput({ projects: [project("P1", "Robô", { disciplineIds: ["d-bio", "d-xx", "d-fis"], imageUrl: "https://img/r.png" })] }),
    );
    expect(item.disciplines.map((d) => d.id)).toEqual(["d-bio", "d-fis"]);
    expect(item.avatarUrl).toBe("https://img/r.png");
  });

  it("sem imagem não inventa avatarUrl", () => {
    expect("avatarUrl" in buildLiveProjectItems(baseInput())[0]).toBe(false);
  });
});

describe("buildLiveProjectItems — visão restrita (não gerencia)", () => {
  it("totais e andamento contam só os vínculos DO PRÓPRIO usuário", () => {
    const items = buildLiveProjectItems(baseInput({ scoped: true, currentEvaluatorId: "u2" }));
    // u2 está em A1 (em andamento) e A3 (agendada); NÃO conta A2 nem a avaliação concluída de u1
    expect(byId(items, "P1")).toMatchObject({ totalEvaluations: 1, completedEvaluations: 0, evaluationState: "in_progress" });
    expect(byId(items, "P2")).toMatchObject({ totalEvaluations: 1, evaluationState: "pending" });
    expect(byId(items, "P1").isAssignedToMe).toBe(true);
  });

  it("não vaza o andamento de outros avaliadores no estado do projeto", () => {
    // u1 só avalia A2 (concluída). O "em andamento" de u2 em A1 não pode contaminar o estado de u1.
    const items = buildLiveProjectItems(baseInput({ scoped: true, currentEvaluatorId: "u1" }));
    expect(byId(items, "P1")).toMatchObject({ totalEvaluations: 2, completedEvaluations: 2, evaluationState: "completed" });
  });

  it("quem nem é membro (id nulo) não tem nenhuma avaliação nem projeto atribuído, nem vê andamento", () => {
    const items = buildLiveProjectItems(baseInput({ scoped: true, currentEvaluatorId: null }));
    expect(items.every((item) => item.totalEvaluations === 0 && !item.isAssignedToMe)).toBe(true);
    expect(items.every((item) => item.evaluationState === null)).toBe(true);
  });
});

describe("buildLiveProjectItems — vínculo aberto que ninguém pegou", () => {
  const open = { ...assignment("A9", "P3", []), accessMode: "open" as const };

  it("conta 1 avaliação prevista e o projeto fica `open`, também para quem não gerencia", () => {
    const managed = buildLiveProjectItems(baseInput({ formAssignments: [open] }));
    expect(byId(managed, "P3")).toMatchObject({ totalEvaluations: 1, completedEvaluations: 0, evaluationState: "open" });

    const scoped = buildLiveProjectItems(baseInput({ formAssignments: [open], scoped: true, currentEvaluatorId: "u1" }));
    expect(byId(scoped, "P3")).toMatchObject({ totalEvaluations: 1, evaluationState: "open", isAssignedToMe: false });
  });

  it("depois que alguém pega a vaga, quem não está nele ainda vê o projeto como aberto enquanto houver vaga", () => {
    const taken = { ...open, gradedEvaluators: [{ userId: "u2", name: "u2", avatarUrl: null, role: "evaluator", scheduledAt: null }], openEvaluatorsLimit: 3 };
    const other = buildLiveProjectItems(baseInput({ formAssignments: [taken], scoped: true, currentEvaluatorId: "u1" }));
    expect(byId(other, "P3")).toMatchObject({ totalEvaluations: 1, evaluationState: "open" });

    const full = { ...taken, openEvaluatorsLimit: 1 };
    const noRoom = buildLiveProjectItems(baseInput({ formAssignments: [full], scoped: true, currentEvaluatorId: "u1" }));
    expect(byId(noRoom, "P3")).toMatchObject({ totalEvaluations: 0, evaluationState: null });
  });

  it("junto de um vínculo designado o projeto segue a regra normal", () => {
    const items = buildLiveProjectItems(baseInput({ formAssignments: [open, assignment("A8", "P3", ["u1"])] }));
    expect(byId(items, "P3")).toMatchObject({ totalEvaluations: 2, evaluationState: "pending" });
  });
});

describe("filterLiveProjects", () => {
  const items = buildLiveProjectItems(
    baseInput({
      projects: [
        project("P1", "Robô", { description: "Braço mecânico", disciplineIds: ["d-fis"] }),
        project("P2", "Água", { disciplineIds: ["d-bio"], groupMembers: [{ id: "m", name: "Joaquim Álvares", avatar: null }] }),
        project("P3", "Sem vínculo"),
      ],
    }),
  );

  it("sem filtros devolve tudo", () => {
    expect(filterLiveProjects(items, {})).toHaveLength(3);
  });

  it("busca ignora acento e caixa, em nome, descrição, disciplina e integrantes", () => {
    expect(filterLiveProjects(items, { search: "agua" }).map((p) => p.id)).toEqual(["P2"]);
    expect(filterLiveProjects(items, { search: "MECANICO" }).map((p) => p.id)).toEqual(["P1"]);
    expect(filterLiveProjects(items, { search: "fisica" }).map((p) => p.id)).toEqual(["P1"]);
    expect(filterLiveProjects(items, { search: "alvares" }).map((p) => p.id)).toEqual(["P2"]);
    expect(filterLiveProjects(items, { search: "   " })).toHaveLength(3);
    expect(filterLiveProjects(items, { search: "nada" })).toHaveLength(0);
  });

  it("filtra por disciplina, sessão e estado, combinando", () => {
    expect(filterLiveProjects(items, { disciplineId: "d-bio" }).map((p) => p.id)).toEqual(["P2"]);
    expect(filterLiveProjects(items, { sessionIds: ["S1"] }).map((p) => p.id)).toEqual(["P1"]);
    expect(filterLiveProjects(items, { state: "unassigned" }).map((p) => p.id)).toEqual(["P3"]);
    expect(filterLiveProjects(items, { sessionIds: ["S2"], state: "in_progress" })).toHaveLength(0);
  });

  it("vários ids na mesma chave somam (OU); chaves diferentes cruzam (E)", () => {
    expect(filterLiveProjects(items, { projectIds: ["P1", "P3"] }).map((p) => p.id)).toEqual(["P1", "P3"]);
    expect(filterLiveProjects(items, { projectIds: ["P1", "P3"], sessionIds: ["S1"] }).map((p) => p.id)).toEqual(["P1"]);
  });
});

describe("resolveLiveFilterTargets", () => {
  it("dá nome aos ids pedidos, na ordem pedida, sem repetir e sem os inexistentes", () => {
    const targets = resolveLiveFilterTargets(
      { sessionIds: ["S2", "x", "S2"], projectIds: ["P1"] },
      [{ id: "S1", title: "Manhã" }, { id: "S2", title: "Tarde" }],
      [{ id: "P1", name: "Robô" }],
    );
    expect(targets).toEqual({ sessions: [{ id: "S2", title: "Tarde" }], projects: [{ id: "P1", name: "Robô" }] });
  });

  it("aceita ?sessionId= único ou repetido", () => {
    expect(LiveProjectsQueryDto.parse({ sessionId: "a" }).sessionId).toEqual(["a"]);
    expect(LiveProjectsQueryDto.parse({ sessionId: ["a", "b"] }).sessionId).toEqual(["a", "b"]);
    expect(LiveProjectsQueryDto.parse({}).sessionId).toBeUndefined();
  });
});

describe("normalizeLiveSearchText", () => {
  it("tira acento e põe em minúsculas", () => {
    expect(normalizeLiveSearchText("Ação Física")).toBe("acao fisica");
  });
});

describe("sortLiveProjects", () => {
  const items = buildLiveProjectItems(baseInput({ projects: [project("P1", "Robô"), project("P2", "Água"), project("P3", "Zebra")] }));
  const ids = (sorted: LiveProjectItem[]) => sorted.map((p) => p.id);

  it("por nome respeita o pt-BR (Água antes de Robô) nos dois sentidos", () => {
    expect(ids(sortLiveProjects(items, "nameAsc"))).toEqual(["P2", "P1", "P3"]);
    expect(ids(sortLiveProjects(items, "nameDesc"))).toEqual(["P3", "P1", "P2"]);
  });

  it("por progresso: mais avaliados primeiro; empate pelo nome; sem avaliador por último", () => {
    // P1 2/3 · P2 0/1 · P3 0/0
    expect(ids(sortLiveProjects(items, "progressDesc"))).toEqual(["P1", "P2", "P3"]);
    expect(ids(sortLiveProjects(items, "progressAsc"))).toEqual(["P2", "P3", "P1"]);
  });

  it("não muta a entrada", () => {
    const before = ids(items);
    sortLiveProjects(items, "nameDesc");
    expect(ids(items)).toEqual(before);
  });
});

describe("summarizeLiveProjects / buildLiveProjectFacets / paginateLiveProjects", () => {
  const items = buildLiveProjectItems(
    baseInput({
      projects: [
        project("P1", "Robô", { disciplineIds: ["d-fis", "d-bio"] }),
        project("P2", "Água", { disciplineIds: ["d-bio"] }),
        project("P3", "Sem vínculo"),
      ],
    }),
  );

  it("resumo conta por estado", () => {
    expect(summarizeLiveProjects(items)).toEqual({ total: 3, completed: 0, inProgress: 1, pending: 1, open: 0, unassigned: 1 });
    expect(summarizeLiveProjects([])).toEqual({ total: 0, completed: 0, inProgress: 0, pending: 0, open: 0, unassigned: 0 });
  });

  it("facets: disciplinas únicas em A→Z e só as sessões usadas, na ordem cronológica recebida", () => {
    const facets = buildLiveProjectFacets(items, [
      { id: "S0", title: "Sem projetos" },
      { id: "S2", title: "Tarde" },
      { id: "S1", title: "Manhã" },
    ]);
    expect(facets.disciplines.map((d) => d.name)).toEqual(["Biologia", "Física"]);
    expect(facets.sessions.map((s) => s.id)).toEqual(["S2", "S1"]);
  });

  it("paginação fatia por página e tamanho; página além do fim é vazia", () => {
    const list = [1, 2, 3, 4, 5];
    expect(paginateLiveProjects(list, 1, 2)).toEqual([1, 2]);
    expect(paginateLiveProjects(list, 3, 2)).toEqual([5]);
    expect(paginateLiveProjects(list, 4, 2)).toEqual([]);
  });
});

describe("LiveProjectsQueryDto", () => {
  it("aplica os padrões da aba", () => {
    expect(LiveProjectsQueryDto.parse({})).toMatchObject({ scope: "mine", sort: "nameAsc", page: 1, pageSize: 12 });
  });

  it("converte página/tamanho vindos da query string e apara a busca", () => {
    expect(LiveProjectsQueryDto.parse({ page: "3", pageSize: "20", search: "  robô " })).toMatchObject({
      page: 3,
      pageSize: 20,
      search: "robô",
    });
  });

  it("rejeita valores fora do contrato", () => {
    expect(() => LiveProjectsQueryDto.parse({ scope: "todos" })).toThrow();
    expect(() => LiveProjectsQueryDto.parse({ sort: "random" })).toThrow();
    expect(() => LiveProjectsQueryDto.parse({ state: "done" })).toThrow();
    expect(() => LiveProjectsQueryDto.parse({ page: "0" })).toThrow();
    expect(() => LiveProjectsQueryDto.parse({ pageSize: String(LIVE_PROJECTS_MAX_PAGE_SIZE + 1) })).toThrow();
  });
});
