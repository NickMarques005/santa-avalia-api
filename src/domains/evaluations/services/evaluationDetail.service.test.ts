import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Bundle do detalhe (`GET /evaluations/:id/detail`) com o Mongo SUBSTITUÍDO: prova a privacidade (o avaliador só vê a
 * PRÓPRIA entrada, sem pesos, e-mail/RA nem o motivo do descarte), a visão de quem gerencia, a dica `edit` (mesma decisão
 * do autosave) e a disponibilidade derivada da sessão.
 */

const OID = (n: number) => n.toString(16).padStart(24, "0");
const EVALUATOR = OID(10);
const OTHER_EVALUATOR = OID(11);
const ORGANIZER = OID(20);
const EVENT_ID = OID(1);
const PROJECT_ID = OID(2);
const FORM_ID = OID(3);
const FA_ID = OID(4);

const state = vi.hoisted(() => ({
  evaluation: null as any,
  event: null as any,
  requesterOid: "" as string,
  canManage: false,
  form: null as any,
  project: null as any,
  assignment: null as any,
  sessionAssignment: null as any,
  session: null as any,
  assignmentEvaluations: [] as any[],
  projectSelect: "" as string,
  presentation: null as any,
  presentationProject: null as any,
  pairEvaluations: [] as any[],
}));

vi.mock("../repositories/evaluations.repository", () => ({
  EvaluationsRepository: {
    findEvaluationById: vi.fn(async () => state.evaluation),
    findStatusesByFormAssignment: vi.fn(async () => state.assignmentEvaluations),
  },
}));
vi.mock("@utils/helpers/user/resolveUserObjectId.helper", () => ({ resolveUserObjectId: vi.fn(async () => state.requesterOid) }));
vi.mock("@domains/events/helpers/loadEventWithMembers.helper", () => ({ getEventWithMembers: vi.fn(async () => state.event) }));
vi.mock("@domains/events/helpers/checkEventPermission.helper", () => ({ checkEventPermission: vi.fn(() => state.canManage) }));
vi.mock("@domains/forms/models/form.model", () => ({ FormModel: { findById: vi.fn(() => ({ lean: async () => state.form })) } }));
vi.mock("@domains/projects/models/project.model", () => ({
  ProjectModel: {
    findById: vi.fn(() => ({
      select: (fields: string) => {
        state.projectSelect = fields;
        return { lean: async () => state.project };
      },
    })),
  },
}));
vi.mock("@domains/formAssignments/repositories/formAssignment.repository", () => ({
  FormAssignmentRepository: { findById: vi.fn(async () => state.assignment) },
}));
vi.mock("@domains/eventSessions/repositories/projectSessionAssignment.repository", () => ({
  ProjectSessionAssignmentRepository: { findByFormAssignmentId: vi.fn(async () => state.sessionAssignment) },
}));
vi.mock("@domains/eventSessions/repositories/eventSession.repository", () => ({
  EventSessionRepository: { findById: vi.fn(async () => state.session) },
}));

vi.mock("@domains/presentations/helpers/presentationEvaluationAccess.helper", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadPresentationEvaluationContext: vi.fn(async () => state.presentation),
}));
vi.mock("@domains/presentations/helpers/presentationAccess.helper", () => ({
  loadPresentationForActor: vi.fn(async () => {
    if (!state.canManage) throw new Error("forbidden");
    return { userId: state.requesterOid, canManage: true };
  }),
}));
vi.mock("@domains/presentations/models/presentation-project.model", () => ({
  PresentationProjectModel: { findById: vi.fn(() => ({ select: () => ({ lean: async () => state.presentationProject }) })) },
}));
vi.mock("../models/evaluation.model", () => ({
  EvaluationModel: { find: vi.fn(() => ({ select: () => ({ lean: async () => state.pairEvaluations }) })) },
}));
vi.mock("@domains/users/models/user.model", () => ({
  UserModel: {
    find: vi.fn(() => ({ select: () => ({ lean: async () => [{ _id: EVALUATOR, name: "Ana", avatar: null, role: "avaliador" }] }) })),
  },
}));

import { getEvaluationDetailService } from "./evaluationDetail.service";

const minutesFromNow = (m: number) => new Date(Date.now() + m * 60_000);

beforeEach(() => {
  state.evaluation = {
    _id: OID(100),
    contextType: "event",
    eventId: EVENT_ID,
    formId: FORM_ID,
    projectId: PROJECT_ID,
    formAssignmentId: FA_ID,
    evaluatorId: EVALUATOR,
    status: "in_progress",
    answers: [{ questionId: "q1", answer: "ok" }],
    lockedAt: null,
    discarded: false,
  };
  state.event = {
    id: EVENT_ID,
    name: "Feira de Ciências",
    slug: "feira",
    status: "in_progress",
    isArchived: false,
    memberIds: [EVALUATOR, OTHER_EVALUATOR, ORGANIZER],
    organizerIds: [ORGANIZER],
    effectiveStartAt: new Date("2099-10-10T09:00:00Z"),
    effectiveEndAt: new Date("2099-10-10T18:00:00Z"),
  };
  state.requesterOid = EVALUATOR;
  state.canManage = false;
  state.form = { _id: FORM_ID, title: "Rubrica", type: "event", status: "published", isPublished: true, eventId: EVENT_ID, sections: [{ id: "s1", content: [] }], settings: { evaluation: { scoringMode: "none" } }, collaborators: [{ id: "x" }], viewToken: "tok", ownerId: "o" };
  state.project = {
    _id: PROJECT_ID,
    name: "Horta Solar",
    description: "Horta",
    image: { url: "https://img" },
    isPublished: true,
    disciplineIds: [OID(50)],
    // simula uma projeção que falhou: e-mail/RA NÃO podem passar do builder
    groupMembers: [{ id: OID(60), name: "Aluno 1", avatar: null, isLeader: true, email: "aluno@escola.com", ra: "999" }],
  };
  state.assignment = {
    _id: FA_ID,
    formId: FORM_ID,
    projectId: PROJECT_ID,
    eventId: EVENT_ID,
    accessMode: "restricted",
    restrictedToSessionPeriod: true,
    relativeWeight: 60,
    gradedEvaluators: [
      { userId: EVALUATOR, name: "Ana", role: "evaluator", consolidationWeight: 70 },
      { userId: OTHER_EVALUATOR, name: "Bia", role: "evaluator", consolidationWeight: 30 },
    ],
  };
  state.sessionAssignment = null;
  state.session = null;
  state.assignmentEvaluations = [
    { evaluatorId: EVALUATOR, status: "in_progress" },
    { evaluatorId: OTHER_EVALUATOR, status: "completed", discarded: false },
  ];
});

describe("o próprio avaliador", () => {
  it("recebe o bundle completo e é marcado como avaliador (não gerencia)", async () => {
    const bundle = await getEvaluationDetailService(OID(100), "uid-ana");

    expect(bundle.viewer).toEqual({ isEvaluator: true, canManage: false, canViewProjectResult: false, projectResultAccess: "not_released", canUndoNoShow: false });
    expect(bundle.evaluation).toMatchObject({ id: OID(100), status: "in_progress" });
    expect(bundle.form).toMatchObject({ id: FORM_ID, title: "Rubrica", sections: [{ id: "s1", content: [] }] });
    expect(bundle.event).toMatchObject({ id: EVENT_ID, name: "Feira de Ciências", slug: "feira" });
    expect(bundle.project).toMatchObject({ id: PROJECT_ID, name: "Horta Solar", imageUrl: "https://img", isPublished: true });
    expect(bundle.edit).toEqual({ allowed: true, code: null, message: null, details: null });
  });

  it("vê só a PRÓPRIA entrada no vínculo — sem o outro avaliador, sem consolidationWeight e sem o peso do vínculo", async () => {
    const bundle = await getEvaluationDetailService(OID(100), "uid-ana");

    expect(bundle.assignedEvaluators.map((e) => e.userId)).toEqual([EVALUATOR]);
    expect(bundle.assignedEvaluators[0]).toMatchObject({ name: "Ana", hasCompleted: false });
    expect(bundle.formAssignment.gradedEvaluators.map((e) => e.userId)).toEqual([EVALUATOR]);
    expect(bundle.formAssignment.relativeWeight).toBeNull();
    const text = JSON.stringify(bundle);
    expect(text).not.toContain("Bia");
    expect(text).not.toContain("consolidationWeight");
  });

  it("e-mail e RA do grupo do projeto NUNCA saem", async () => {
    const bundle = await getEvaluationDetailService(OID(100), "uid-ana");

    expect(bundle.teamMembers).toEqual([{ id: OID(60), name: "Aluno 1", avatar: null, isLeader: true }]);
    expect(bundle.project.groupMembers).toEqual(bundle.teamMembers);
    const text = JSON.stringify(bundle);
    expect(text).not.toContain("aluno@escola.com");
    expect(text).not.toContain("999");
  });

  it("a projeção pedida ao Mongo para o projeto NÃO inclui e-mail nem RA (nem chegam à memória do serviço)", async () => {
    await getEvaluationDetailService(OID(100), "uid-ana");

    expect(state.projectSelect).toContain("groupMembers.name");
    expect(state.projectSelect).not.toMatch(/email|\bra\b|groupMembers\.ra/);
  });

  it("o formulário vai sem colaboradores, dono nem token de visualização", async () => {
    const bundle = await getEvaluationDetailService(OID(100), "uid-ana");

    expect(bundle.form).not.toHaveProperty("collaborators");
    expect(bundle.form).not.toHaveProperty("viewToken");
    expect(bundle.form).not.toHaveProperty("ownerId");
  });

  it("o motivo do descarte é removido da avaliação, mas `discarded` fica", async () => {
    state.evaluation = { ...state.evaluation, discarded: true, discardReason: "motivo interno", discardedById: ORGANIZER };

    const bundle = await getEvaluationDetailService(OID(100), "uid-ana");

    expect(bundle.evaluation).toMatchObject({ discarded: true });
    expect(bundle.evaluation).not.toHaveProperty("discardReason");
    expect(bundle.evaluation).not.toHaveProperty("discardedById");
  });
});

describe("canViewProjectResult (evaluation.resultsVisibleToEvaluators)", () => {
  const ON = { evaluation: { resultsVisibleToEvaluators: true } };

  it("avaliador que enviou, evento terminado e configuração ligada: pode abrir o resultado do projeto", async () => {
    state.evaluation = { ...state.evaluation, status: "completed" };
    state.event = { ...state.event, status: "closed", settings: ON };

    const bundle = await getEvaluationDetailService(OID(100), "uid-ana");

    expect(bundle.viewer.canViewProjectResult).toBe(true);
  });

  it.each([
    ["evento em andamento", () => (state.event = { ...state.event, settings: ON })],
    ["configuração desligada", () => (state.event = { ...state.event, status: "closed" })],
    ["avaliação ainda não enviada", () => (state.event = { ...state.event, status: "closed", settings: ON })],
  ])("não pode: %s", async (_name, arrange) => {
    state.evaluation = { ...state.evaluation, status: "completed" };
    arrange();
    if (_name === "avaliação ainda não enviada") state.evaluation = { ...state.evaluation, status: "in_progress" };

    const bundle = await getEvaluationDetailService(OID(100), "uid-ana");

    expect(bundle.viewer.canViewProjectResult).toBe(false);
  });
});

describe("dica `edit` (a mesma decisão do autosave)", () => {
  it.each([
    ["evento encerrado", () => (state.event = { ...state.event, status: "completed" }), "EVENT_ALREADY_FINISHED"],
    ["avaliação enviada", () => (state.evaluation = { ...state.evaluation, status: "completed" }), "EVALUATION_NOT_EDITABLE"],
    ["avaliação descartada", () => (state.evaluation = { ...state.evaluation, discarded: true }), "EVALUATION_DISCARDED"],
    ["bloqueada manualmente", () => (state.evaluation = { ...state.evaluation, lockedAt: new Date() }), "EVALUATION_LOCKED"],
    ["saiu do evento", () => (state.event = { ...state.event, memberIds: [OTHER_EVALUATOR, ORGANIZER] }), "EVALUATOR_NOT_EVENT_MEMBER"],
  ])("%s ⇒ edit.allowed=false com o código %s", async (_name, arrange, code) => {
    arrange();

    const { edit } = await getEvaluationDetailService(OID(100), "uid-ana");

    expect(edit).toMatchObject({ allowed: false, code });
    expect(edit?.message).toBeTruthy();
  });

  it("quem está só em organizerIds ainda é membro (a dica não o bloqueia)", async () => {
    state.event = { ...state.event, memberIds: [OTHER_EVALUATOR], organizerIds: [EVALUATOR] };

    const { edit } = await getEvaluationDetailService(OID(100), "uid-ana");

    expect(edit?.allowed).toBe(true);
  });

  it("fora da janela da sessão e ainda não iniciada ⇒ EVALUATION_OUTSIDE_SESSION com a janela; e o status exibido vira scheduled", async () => {
    state.evaluation = { ...state.evaluation, status: "available" };
    state.sessionAssignment = { eventSessionId: OID(70) };
    state.session = { _id: OID(70), eventId: EVENT_ID, slotId: "s", startsAt: minutesFromNow(30), endsAt: minutesFromNow(90), timezone: "America/Sao_Paulo" };

    const bundle = await getEvaluationDetailService(OID(100), "uid-ana");

    expect(bundle.edit).toMatchObject({ allowed: false, code: "EVALUATION_OUTSIDE_SESSION", details: { reason: "before_session" } });
    expect(bundle.evaluation.status).toBe("scheduled"); // derivado da janela; o persistido segue available
    expect(bundle.availability).toMatchObject({ open: false, reason: "before_session" });
    expect(bundle.occurrence).toMatchObject({ id: OID(70), eventId: EVENT_ID, timezone: "America/Sao_Paulo", status: "scheduled" });
  });

  it("quem já iniciou termina depois que a sessão fecha (a janela só impede COMEÇAR)", async () => {
    state.sessionAssignment = { eventSessionId: OID(70) };
    state.session = { _id: OID(70), startsAt: minutesFromNow(-120), endsAt: minutesFromNow(-30) };

    const bundle = await getEvaluationDetailService(OID(100), "uid-ana");

    expect(bundle.edit?.allowed).toBe(true);
    expect(bundle.availability).toMatchObject({ open: false, reason: "after_session" });
  });
});

describe("quem gerencia avaliações do evento", () => {
  beforeEach(() => {
    state.requesterOid = ORGANIZER;
    state.canManage = true;
  });

  it("vê todos os avaliadores, com pesos e o progresso de cada um; `edit` é null (não edita pela avaliação de outro)", async () => {
    const bundle = await getEvaluationDetailService(OID(100), "uid-org");

    expect(bundle.viewer).toEqual({ isEvaluator: false, canManage: true, canViewProjectResult: true, projectResultAccess: "released", canUndoNoShow: false });
    expect(bundle.edit).toBeNull();
    expect(bundle.assignedEvaluators.map((e) => [e.userId, e.hasCompleted, e.consolidationWeight])).toEqual([
      [EVALUATOR, false, 70],
      [OTHER_EVALUATOR, true, 30],
    ]);
    expect(bundle.formAssignment.relativeWeight).toBe(60);
  });

  it("vê o motivo do descarte", async () => {
    state.evaluation = { ...state.evaluation, discarded: true, discardReason: "motivo interno", discardedById: ORGANIZER };

    const bundle = await getEvaluationDetailService(OID(100), "uid-org");

    expect(bundle.evaluation).toMatchObject({ discarded: true, discardReason: "motivo interno" });
  });

  it("o gerente que TAMBÉM é o avaliador vê tudo e ainda recebe a dica de edição", async () => {
    state.evaluation = { ...state.evaluation, evaluatorId: ORGANIZER, discarded: true, discardReason: "motivo interno" };

    const bundle = await getEvaluationDetailService(OID(100), "uid-org");

    expect(bundle.viewer).toEqual({ isEvaluator: true, canManage: true, canViewProjectResult: true, projectResultAccess: "released", canUndoNoShow: false });
    expect(bundle.edit).toMatchObject({ allowed: false, code: "EVALUATION_DISCARDED" });
    expect(bundle.evaluation).toMatchObject({ discardReason: "motivo interno" });
    expect(bundle.assignedEvaluators).toHaveLength(2);
  });
});

describe("recusas", () => {
  it("terceiro sem permissão de gerenciar ⇒ 403", async () => {
    state.requesterOid = OID(99);

    await expect(getEvaluationDetailService(OID(100), "uid-intruso")).rejects.toMatchObject({ statusCode: 403 });
  });

  it("avaliação inexistente ⇒ 404; evento, formulário, projeto ou vínculo ausentes ⇒ 404", async () => {
    state.evaluation = null;
    await expect(getEvaluationDetailService(OID(100), "uid-ana")).rejects.toMatchObject({ statusCode: 404 });

    beforeEachReset();
    state.event = null;
    await expect(getEvaluationDetailService(OID(100), "uid-ana")).rejects.toMatchObject({ statusCode: 404 });

    for (const missing of ["form", "project", "assignment"] as const) {
      beforeEachReset();
      state[missing] = null;
      await expect(getEvaluationDetailService(OID(100), "uid-ana")).rejects.toMatchObject({ statusCode: 404 });
    }
  });

  it("avaliação de apresentação de outra pessoa ⇒ 403 (só o próprio avaliador abre)", async () => {
    usePresentation("in_progress");
    state.requesterOid = OTHER_EVALUATOR;
    await expect(getEvaluationDetailService(OID(100), "uid-outro")).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe("avaliação de apresentação", () => {
  it("devolve o bundle sem evento, com a apresentação e o avaliador do par", async () => {
    usePresentation("in_progress");
    const bundle = await getEvaluationDetailService(OID(100), "uid-ana");
    expect(bundle.event).toBeNull();
    expect((bundle as any).presentation).toMatchObject({ name: "Banca", status: "in_progress" });
    expect(bundle.project).toMatchObject({ name: "App", eventId: null });
    expect(bundle.teamMembers).toEqual([{ id: "member-0", name: "Bia", avatar: null, isLeader: true }]);
    expect(bundle.assignedEvaluators).toEqual([expect.objectContaining({ userId: EVALUATOR, name: "Ana" })]);
    expect(bundle.edit).toMatchObject({ allowed: true });
  });

  it.each([
    ["draft", "PRESENTATION_NOT_STARTED"],
    ["finished", "PRESENTATION_FINISHED"],
  ])("apresentação %s ⇒ somente leitura (%s)", async (status, code) => {
    usePresentation(status);
    const bundle = await getEvaluationDetailService(OID(100), "uid-ana");
    expect(bundle.edit).toMatchObject({ allowed: false, code });
  });

  it("quem saiu da apresentação ⇒ somente leitura", async () => {
    usePresentation("in_progress");
    state.presentation.creatorId = ORGANIZER;
    state.presentation.participants = [{ userId: ORGANIZER }];
    const bundle = await getEvaluationDetailService(OID(100), "uid-ana");
    expect(bundle.edit).toMatchObject({ allowed: false, code: "EVALUATOR_NOT_PRESENTATION_MEMBER" });
  });

  it("avaliador: resultado só depois de encerrada e com a própria enviada", async () => {
    usePresentation("in_progress");
    expect((await getEvaluationDetailService(OID(100), "uid-ana")).viewer).toMatchObject({
      canManage: false,
      projectResultAccess: "after_event_end",
    });
    usePresentation("finished");
    expect((await getEvaluationDetailService(OID(100), "uid-ana")).viewer.projectResultAccess).toBe("needs_submission");
    usePresentation("finished");
    state.evaluation.status = "completed";
    expect((await getEvaluationDetailService(OID(100), "uid-ana")).viewer).toMatchObject({
      canViewProjectResult: true,
      projectResultAccess: "released",
    });
  });

  it("gestão abre a avaliação de outro só para ler", async () => {
    usePresentation("in_progress");
    state.requesterOid = ORGANIZER;
    state.canManage = true;
    const bundle = await getEvaluationDetailService(OID(100), "uid-org");
    expect(bundle.viewer).toMatchObject({ isEvaluator: false, canManage: true, projectResultAccess: "released" });
    expect(bundle.edit).toBeNull();
  });

  it("participante comum não abre a avaliação de outro", async () => {
    usePresentation("in_progress");
    state.requesterOid = OTHER_EVALUATOR;
    state.canManage = false;
    await expect(getEvaluationDetailService(OID(100), "uid-other")).rejects.toThrow("Sem permissão");
  });
});

/** Restaura os fixtures entre as iterações de um mesmo `it` (o `beforeEach` só roda entre testes). */
function usePresentation(status: string) {
  state.evaluation = { ...state.evaluation, contextType: "presentation", eventId: null, presentationId: OID(50) };
  state.presentation = { _id: OID(50), name: "Banca", status, creatorId: ORGANIZER, participants: [{ userId: ORGANIZER }, { userId: EVALUATOR }] };
  state.presentationProject = { _id: PROJECT_ID, name: "App", groupMembers: [{ name: "Bia", isLeader: true }] };
  state.pairEvaluations = [{ evaluatorId: EVALUATOR, status: "in_progress" }];
}

function beforeEachReset() {
  state.evaluation = {
    _id: OID(100),
    contextType: "event",
    eventId: EVENT_ID,
    formId: FORM_ID,
    projectId: PROJECT_ID,
    formAssignmentId: FA_ID,
    evaluatorId: EVALUATOR,
    status: "in_progress",
    answers: [],
  };
  state.event = { id: EVENT_ID, name: "Feira", status: "in_progress", isArchived: false, memberIds: [EVALUATOR], organizerIds: [] };
  state.form = { _id: FORM_ID, title: "Rubrica", type: "event", status: "published", sections: [] };
  state.project = { _id: PROJECT_ID, name: "Horta", groupMembers: [] };
  state.assignment = { _id: FA_ID, formId: FORM_ID, projectId: PROJECT_ID, eventId: EVENT_ID, gradedEvaluators: [] };
}
