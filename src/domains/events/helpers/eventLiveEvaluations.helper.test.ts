import { describe, expect, it } from "vitest";
import { EventSession } from "@app-types/features/eventSession/eventSession.types";
import { EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";
import { LiveEvaluationSummary } from "../dtos/eventLiveEvaluations.dto";
import {
  LiveGroupsInput,
  LiveProjectCard,
  LiveRawFormAssignment,
  UNASSIGNED_GROUP_ID,
  buildLiveActiveEvaluations,
  buildLiveEvaluationGroups,
  evaluationByKey,
  pickAggregateStatus,
  toTemporalState,
} from "./eventLiveEvaluations.helper";

const NOW = new Date("2026-10-10T12:00:00.000Z");
const MIN = 60_000;
const at = (offsetMin: number) => new Date(NOW.getTime() + offsetMin * MIN).toISOString();

const session = (id: string, startMin: number, endMin: number, extra: Partial<EventSession> = {}): EventSession => ({
  id,
  eventId: "ev1",
  slotId: "slot-1",
  date: "2026-10-10",
  startsAt: at(startMin),
  endsAt: at(endMin),
  orphaned: false,
  status: "upcoming",
  createdAt: at(-1000),
  ...extra,
});

const evaluator = (userId: string, extra: object = {}) => ({
  userId,
  name: `Avaliador ${userId}`,
  avatarUrl: null,
  role: "evaluator",
  scheduledAt: null,
  consolidationWeight: 2,
  ...extra,
});

const assignment = (id: string, projectId: string, evaluators: string[], createdMin = 0): LiveRawFormAssignment => ({
  id,
  formId: `form-${id}`,
  projectId,
  eventId: "ev1",
  gradedEvaluators: evaluators.map((userId) => evaluator(userId)),
  accessMode: "restricted",
  restrictedToSessionPeriod: true,
  relativeWeight: 50,
  createdAt: at(-500 + createdMin),
});

const evaluation = (formAssignmentId: string, evaluatorId: string, status: EvaluationStatus, extra: object = {}): LiveEvaluationSummary => ({
  id: `eval-${formAssignmentId}-${evaluatorId}`,
  contextType: "event",
  eventId: "ev1",
  formId: `form-${formAssignmentId}`,
  projectId: "irrelevante",
  formAssignmentId,
  evaluatorId,
  status,
  scheduledAt: null,
  lockedAt: null,
  lockedById: null,
  createdAt: at(-100),
  updatedAt: at(-10),
  ...extra,
});

const card = (id: string, extra: Partial<LiveProjectCard> = {}): LiveProjectCard => ({ id, name: `Projeto ${id}`, imageUrl: null, disciplineIds: [], ...extra });

const baseInput = (overrides: Partial<LiveGroupsInput> = {}): LiveGroupsInput => ({
  now: NOW,
  sessions: [session("s1", -30, 30), session("s2", 60, 120)],
  sessionAssignments: [
    { formAssignmentId: "fa1", eventSessionId: "s1" },
    { formAssignmentId: "fa2", eventSessionId: "s1" },
    { formAssignmentId: "fa3", eventSessionId: "s2" },
  ],
  formAssignments: [
    assignment("fa1", "p1", ["u1", "u2"], 1),
    assignment("fa2", "p1", ["u1"], 2),
    assignment("fa3", "p2", ["u2"], 3),
    assignment("fa4", "p1", ["u1"], 4), // sem sessão
  ],
  projects: new Map([
    ["p1", card("p1", { disciplineIds: ["d1", "d-sumida"] })],
    ["p2", card("p2")],
  ]),
  disciplines: new Map([["d1", { id: "d1", name: "Biologia" }]]),
  formTitles: new Map([["form-fa1", "Rubrica A"]]),
  evaluations: [],
  unassignedWindow: { startsAt: at(-120), endsAt: at(600) },
  scoped: false,
  ...overrides,
});

describe("pickAggregateStatus", () => {
  it("devolve o status que mais pede atenção", () => {
    expect(pickAggregateStatus(["completed", "in_progress", "scheduled"])).toBe("in_progress");
    expect(pickAggregateStatus(["completed", "scheduled"])).toBe("scheduled");
    expect(pickAggregateStatus(["completed", "no_show"])).toBe("no_show");
    expect(pickAggregateStatus(["completed", "completed"])).toBe("completed");
    expect(pickAggregateStatus(["scheduled", "available"])).toBe("available");
  });
  it("sem nenhuma avaliação é scheduled", () => {
    expect(pickAggregateStatus([])).toBe("scheduled");
  });
});

describe("toTemporalState", () => {
  it("ended / active / future com fronteiras inclusivas", () => {
    expect(toTemporalState(at(-60), at(-1), NOW)).toBe("ended");
    expect(toTemporalState(at(-10), at(10), NOW)).toBe("active");
    expect(toTemporalState(at(0), at(10), NOW)).toBe("active");
    expect(toTemporalState(at(-10), at(0), NOW)).toBe("active");
    expect(toTemporalState(at(5), at(60), NOW)).toBe("future");
  });
});

describe("evaluationByKey", () => {
  it("indexa a avaliação por vínculo × avaliador", () => {
    const byKey = evaluationByKey([evaluation("fa1", "u1", "available"), evaluation("fa1", "u2", "completed")]);
    expect(byKey.get("fa1:u1")?.status).toBe("available");
    expect(byKey.get("fa1:u2")?.status).toBe("completed");
    expect(byKey.size).toBe(2);
  });
});

describe("buildLiveEvaluationGroups — hierarquia", () => {
  it("monta sessão → projeto → vínculo → avaliador, com o bucket 'sem sessão' à parte", () => {
    const { groups, unassigned } = buildLiveEvaluationGroups(baseInput());

    expect(groups.map((g) => [g.occurrence.id, g.temporalState, g.isUnassigned])).toEqual([
      ["s1", "active", false],
      ["s2", "future", false],
    ]);

    const s1 = groups[0];
    expect(s1.projects.map((p) => p.projectId)).toEqual(["p1"]); // fa1 e fa2 são do mesmo projeto
    expect(s1.projects[0].formAssignments.map((f) => f.formAssignment.id)).toEqual(["fa1", "fa2"]);
    expect(s1.projects[0]).toMatchObject({ projectName: "Projeto p1", projectImageUrl: null, disciplines: [{ id: "d1", name: "Biologia" }] });
    expect(s1.projects[0].formAssignments[0]).toMatchObject({ formName: "Rubrica A", aggregateStatus: "scheduled" });
    expect(s1.projects[0].formAssignments[0].evaluators.map((r) => r.evaluator.userId)).toEqual(["u1", "u2"]);

    expect(groups[1].projects.map((p) => p.projectId)).toEqual(["p2"]);

    expect(unassigned).toMatchObject({ isUnassigned: true, temporalState: "active" });
    expect(unassigned!.occurrence).toMatchObject({ id: UNASSIGNED_GROUP_ID, meta: { title: "Horário livre" }, startsAt: at(-120), endsAt: at(600) });
    expect(unassigned!.projects[0].formAssignments.map((f) => f.formAssignment.id)).toEqual(["fa4"]);
  });

  it("sem vínculo sem sessão não há bucket; sessão sem vínculos continua na lista (sem filtro)", () => {
    const { groups, unassigned } = buildLiveEvaluationGroups(
      baseInput({
        sessions: [session("s1", -30, 30), session("vazia", 200, 260)],
        sessionAssignments: [{ formAssignmentId: "fa1", eventSessionId: "s1" }],
        formAssignments: [assignment("fa1", "p1", ["u1"])],
      }),
    );
    expect(unassigned).toBeNull();
    expect(groups.map((g) => g.occurrence.id)).toEqual(["s1", "vazia"]);
    expect(groups[1].projects).toEqual([]);
  });

  it("ordena as sessões por início", () => {
    const { groups } = buildLiveEvaluationGroups(baseInput({ sessions: [session("tarde", 300, 360), session("cedo", -90, -60)] , sessionAssignments: [] }));
    expect(groups.map((g) => g.occurrence.id)).toEqual(["cedo", "tarde"]);
  });

  it("projeto fora do live (não publicado/arquivado) não entra, nem sozinho nem no bucket", () => {
    const { groups, unassigned } = buildLiveEvaluationGroups(baseInput({ projects: new Map([["p2", card("p2")]]) }));
    expect(groups[0].projects).toEqual([]); // fa1/fa2 são do p1, que saiu
    expect(groups[1].projects.map((p) => p.projectId)).toEqual(["p2"]);
    expect(unassigned).toBeNull(); // fa4 também é do p1
  });

  it("sessão órfã só aparece se ainda tem vínculo designado", () => {
    const { groups } = buildLiveEvaluationGroups(
      baseInput({
        sessions: [session("orfa-vazia", 0, 10, { orphaned: true }), session("orfa-com-vinculo", 20, 30, { orphaned: true })],
        sessionAssignments: [{ formAssignmentId: "fa1", eventSessionId: "orfa-com-vinculo" }],
      }),
    );
    expect(groups.map((g) => g.occurrence.id)).toEqual(["orfa-com-vinculo"]);
  });
});

describe("buildLiveEvaluationGroups — avaliações e status", () => {
  it("cada avaliador recebe a própria avaliação; sem avaliação fica null", () => {
    const { groups } = buildLiveEvaluationGroups(
      baseInput({
        evaluations: [evaluation("fa1", "u1", "in_progress"), evaluation("fa1", "u2", "completed")],
      }),
    );
    const fa1 = groups[0].projects[0].formAssignments[0];
    expect(fa1.evaluators[0].evaluation).toMatchObject({ status: "in_progress" });
    expect(fa1.evaluators[1].evaluation).toMatchObject({ status: "completed" });
    expect(fa1.aggregateStatus).toBe("in_progress");

    const fa2 = groups[0].projects[0].formAssignments[1];
    expect(fa2.evaluators[0].evaluation).toBeNull();
    expect(fa2.aggregateStatus).toBe("scheduled");
  });
});

describe("buildLiveEvaluationGroups — disponibilidade derivada (plano 2.D)", () => {
  // s1 está ativa agora (-30..+30), s2 é futura (+60..+120); fa1/fa2 em s1, fa3 em s2, fa4 sem sessão.
  const persistedScheduled = [
    evaluation("fa1", "u1", "scheduled"),
    evaluation("fa3", "u2", "available"),
    evaluation("fa4", "u1", "scheduled"),
  ];

  it("scheduled com a sessão já aberta é exibido como available; available com a sessão ainda futura volta a scheduled", () => {
    const { groups, unassigned } = buildLiveEvaluationGroups(baseInput({ evaluations: persistedScheduled }));

    expect(groups[0].projects[0].formAssignments[0].evaluators[0].evaluation?.status).toBe("available"); // s1 ativa
    expect(groups[1].projects[0].formAssignments[0].evaluators[0].evaluation?.status).toBe("scheduled"); // s2 futura
    expect(unassigned!.projects[0].formAssignments[0].evaluators[0].evaluation?.status).toBe("available"); // sem sessão = aberto
    expect(groups[0].projects[0].formAssignments[0].aggregateStatus).toBe("available"); // o agregado usa o derivado
  });

  it("vínculo que NÃO restringe ao período da sessão está sempre disponível", () => {
    const input = baseInput({
      evaluations: [evaluation("fa3", "u2", "scheduled")],
      formAssignments: [
        assignment("fa1", "p1", ["u1"], 1),
        assignment("fa2", "p1", ["u1"], 2),
        { ...assignment("fa3", "p2", ["u2"], 3), restrictedToSessionPeriod: false },
        assignment("fa4", "p1", ["u1"], 4),
      ],
    });
    expect(buildLiveEvaluationGroups(input).groups[1].projects[0].formAssignments[0].evaluators[0].evaluation?.status).toBe("available");
  });

  it("status que são fatos gravados (in_progress, completed, no_show…) nunca são reinterpretados", () => {
    const { groups } = buildLiveEvaluationGroups(
      baseInput({
        evaluations: [evaluation("fa3", "u2", "in_progress"), evaluation("fa1", "u1", "completed"), evaluation("fa1", "u2", "no_show")],
      }),
    );
    expect(groups[1].projects[0].formAssignments[0].evaluators[0].evaluation?.status).toBe("in_progress"); // sessão futura
    const fa1 = groups[0].projects[0].formAssignments[0].evaluators;
    expect(fa1.map((r) => r.evaluation?.status)).toEqual(["completed", "no_show"]);
  });

  it("não altera o objeto de entrada", () => {
    const original = evaluation("fa1", "u1", "scheduled");
    buildLiveEvaluationGroups(baseInput({ evaluations: [original] }));
    expect(original.status).toBe("scheduled");
  });
});

describe("buildLiveEvaluationGroups — filtros e visão restrita", () => {
  const evaluations = [
    evaluation("fa1", "u1", "completed"),
    evaluation("fa1", "u2", "in_progress"),
    evaluation("fa2", "u1", "completed"),
    evaluation("fa3", "u2", "available"),
  ];

  it("por avaliador: só as linhas dele, vínculos/sessões sem ele somem e o status agregado considera só ele", () => {
    const { groups, unassigned } = buildLiveEvaluationGroups(baseInput({ evaluations, evaluatorId: "u1" }));

    expect(groups.map((g) => g.occurrence.id)).toEqual(["s1"]); // s2 só tem u2
    const fa1 = groups[0].projects[0].formAssignments[0];
    expect(fa1.evaluators.map((r) => r.evaluator.userId)).toEqual(["u1"]);
    expect(fa1.formAssignment.gradedEvaluators.map((e) => e.userId)).toEqual(["u1"]); // não vaza quem mais avalia
    expect(fa1.aggregateStatus).toBe("completed"); // u2 está in_progress, mas u1 não vê isso
    expect(unassigned?.projects[0].formAssignments.map((f) => f.formAssignment.id)).toEqual(["fa4"]);
  });

  it("visão restrita (scoped) esconde pesos de configuração", () => {
    const { groups } = buildLiveEvaluationGroups(baseInput({ evaluations, evaluatorId: "u1", scoped: true }));
    const fa1 = groups[0].projects[0].formAssignments[0];
    expect(fa1.formAssignment.relativeWeight).toBeNull();
    expect(fa1.evaluators[0].evaluator).not.toHaveProperty("consolidationWeight");

    const full = buildLiveEvaluationGroups(baseInput({ evaluations })).groups[0].projects[0].formAssignments[0];
    expect(full.formAssignment.relativeWeight).toBe(50);
    expect(full.evaluators[0].evaluator.consolidationWeight).toBe(2);
  });

  it("por projeto: só as sessões em que o projeto tem vínculo, só com os vínculos dele, e o bucket dele", () => {
    const { groups, unassigned } = buildLiveEvaluationGroups(baseInput({ evaluations, projectId: "p1" }));
    expect(groups.map((g) => g.occurrence.id)).toEqual(["s1"]);
    expect(groups[0].projects.map((p) => p.projectId)).toEqual(["p1"]);

    const p2 = buildLiveEvaluationGroups(baseInput({ evaluations, projectId: "p2" }));
    expect(p2.groups.map((g) => g.occurrence.id)).toEqual(["s2"]);
    expect(p2.unassigned).toBeNull(); // o vínculo sem sessão é do p1
    expect(unassigned?.projects.map((p) => p.projectId)).toEqual(["p1"]);
  });

  it("sessão sem vínculos aparece mesmo filtrando por avaliador; por projeto, não", () => {
    const input = baseInput({
      evaluations,
      sessions: [session("s1", -30, 30), session("s2", 60, 120), session("vazia", 200, 260), session("so-projeto-fora", 300, 360)],
      sessionAssignments: [...baseInput().sessionAssignments, { formAssignmentId: "fa-fora", eventSessionId: "so-projeto-fora" }],
      formAssignments: [...baseInput().formAssignments, assignment("fa-fora", "p-fora", ["u2"], 5)],
    });

    const byEvaluator = buildLiveEvaluationGroups({ ...input, evaluatorId: "u1" }).groups;
    expect(byEvaluator.map((g) => g.occurrence.id)).toEqual(["s1", "vazia", "so-projeto-fora"]); // s2 tem avaliação só do u2
    expect(byEvaluator[1].projects).toEqual([]);

    expect(buildLiveEvaluationGroups({ ...input, projectId: "p1" }).groups.map((g) => g.occurrence.id)).toEqual(["s1"]);
  });

  it("vínculo aberto com vaga aparece para quem ainda não está nele (sem as linhas dos outros, com a lotação)", () => {
    const open = (id: string, evaluators: string[], extra: object = {}) => ({
      ...assignment(id, "p2", evaluators, 6),
      accessMode: "open" as const,
      openEvaluatorsLimit: 2,
      ...extra,
    });
    const input = baseInput({
      evaluations,
      evaluatorId: "u1",
      scoped: true,
      includeAcceptingOpen: true,
      formAssignments: [...baseInput().formAssignments, open("fo1", ["u2"]), open("fo-lotado", ["u2", "u3"]), open("fo-encerrado", ["u2"], { openClosedAt: at(-5) })],
    });

    const bucket = buildLiveEvaluationGroups(input).unassigned!;
    const p2 = bucket.projects.find((p) => p.projectId === "p2")!;
    expect(p2.formAssignments.map((f) => f.formAssignment.id)).toEqual(["fo1"]); // lotado e encerrado não aceitam ninguém novo
    expect(p2.formAssignments[0].evaluators).toEqual([]); // u2 pegou, mas u1 não vê quem
    expect(p2.formAssignments[0].formAssignment.openTakenCount).toBe(1);

    // "Minhas" (sem a flag) segue só com o que é dele
    const mine = buildLiveEvaluationGroups({ ...input, includeAcceptingOpen: false }).unassigned!;
    expect(mine.projects.map((p) => p.projectId)).toEqual(["p1"]);
  });

  it("showPeers (avaliações não anônimas): mesmos vínculos, mas com as linhas dos colegas", () => {
    const input = baseInput({ evaluations, evaluatorId: "u1", scoped: true, showPeers: true });
    const { groups } = buildLiveEvaluationGroups(input);

    expect(groups.map((g) => g.occurrence.id)).toEqual(["s1"]); // s2 continua de fora: u1 não está nele
    const fa1 = groups[0].projects[0].formAssignments[0];
    expect(fa1.evaluators.map((r) => [r.evaluator.userId, r.evaluation?.status])).toEqual([
      ["u1", "completed"],
      ["u2", "in_progress"],
    ]);
    expect(fa1.evaluators[1].evaluator).not.toHaveProperty("consolidationWeight"); // pesos seguem escondidos
    expect(fa1.formAssignment.relativeWeight).toBeNull();
  });

  it("avaliador inexistente vê só as sessões sem vínculos", () => {
    expect(buildLiveEvaluationGroups(baseInput({ evaluations, evaluatorId: "ninguem" }))).toEqual({ groups: [], unassigned: null });
    const withEmpty = buildLiveEvaluationGroups(baseInput({ evaluations, evaluatorId: "ninguem", sessions: [session("s1", -30, 30), session("vazia", 200, 260)] }));
    expect(withEmpty.groups.map((g) => g.occurrence.id)).toEqual(["vazia"]);
  });
});

describe("buildLiveActiveEvaluations", () => {
  const input = () => ({
    evaluations: [
      evaluation("fa1", "u1", "in_progress", { updatedAt: at(-5), projectId: "p1" }),
      evaluation("fa1", "u2", "in_progress", { updatedAt: at(-1), projectId: "p1" }),
      evaluation("fa3", "u2", "in_progress", { updatedAt: at(-20), projectId: "p2" }),
      evaluation("fa2", "u1", "completed", { projectId: "p1" }),
    ],
    formAssignments: [assignment("fa1", "p1", ["u1", "u2"]), assignment("fa2", "p1", ["u1"]), assignment("fa3", "p2", ["u2"])],
    projects: new Map([["p1", card("p1")], ["p2", card("p2")]]),
    formTitles: new Map([["form-fa1", "Rubrica A"], ["form-fa3", "Rubrica C"]]),
  });

  it("lista só in_progress, resolvida com nomes, da mais recente para a mais antiga", () => {
    const rows = buildLiveActiveEvaluations(input());
    expect(rows.map((r) => [r.evaluator.id, r.projectId, r.formName, r.lastActivityAt])).toEqual([
      ["u2", "p1", "Rubrica A", at(-1)],
      ["u1", "p1", "Rubrica A", at(-5)],
      ["u2", "p2", "Rubrica C", at(-20)],
    ]);
    expect(rows[0].evaluator.name).toBe("Avaliador u2");
  });

  it("respeita o limite", () => {
    expect(buildLiveActiveEvaluations({ ...input(), limit: 2 })).toHaveLength(2);
  });

  it("ignora avaliação cujo avaliador saiu do vínculo ou cujo projeto saiu do live", () => {
    const base = input();
    const removedEvaluator = buildLiveActiveEvaluations({
      ...base,
      formAssignments: [assignment("fa1", "p1", ["u1"]), assignment("fa3", "p2", ["u2"])],
    });
    expect(removedEvaluator.map((r) => r.evaluator.id)).toEqual(["u1", "u2"]);
    expect(removedEvaluator.find((r) => r.formAssignmentId === "fa1" && r.evaluator.id === "u2")).toBeUndefined();

    const removedProject = buildLiveActiveEvaluations({ ...base, projects: new Map([["p2", card("p2")]]) });
    expect(removedProject.map((r) => r.projectId)).toEqual(["p2"]);
  });
});
